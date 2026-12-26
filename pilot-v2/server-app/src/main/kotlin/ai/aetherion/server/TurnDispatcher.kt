package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import java.security.MessageDigest
import java.util.HexFormat

internal enum class CampaignVerb {
    CREATE,
    EDIT,
    UNDO,
    REJECT,
    ACCEPT,
    SPEAK,
    PASS,
    REVEAL,
    CANCEL,
    SHEET,
    ROLL,
    CONFIRM,
    REST_SPEND,
    REST_FINISH,
    NPC_STEP,
    BATTLE,
    REACT,
}

@JvmRecord
internal data class CampaignCommand(
    val operation: String,
    val expected: Long,
    val seat: String,
    val verb: CampaignVerb,
    val input: JsonNode,
) {
    init {
        require(operation.matches(Regex("[0-9a-f]{32}")) && expected >= 0 && input.isObject)
        require(seat.matches(Regex("p[1-4]")))
    }

    fun digest(): String = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(trialJson.writeValueAsBytes(this)))

    fun repeatOf(current: CampaignSessionV1?) = current != null && current.receipts.last() == operation && current.lastDigest == digest()

    fun text(key: String) = requireNotNull(input.path(key).textValue())

    fun fields(vararg names: String) {
        require(input.size() == names.size && names.all { input.has(it) })
    }
}

internal class TurnDispatcher(
    private val storage: CampaignStoragePort,
    private val pin: CampaignCatalogPin,
    private val director: StoryPort,
    private val catalog: SqliteCatalogAdapter,
    private val dice: DicePort,
    private val recall: EpisodeRecall? = null,
) {
    private val format = "campaign-v3"
    private val battle by lazy { CampaignBattle(catalog, dice) }
    private val play by lazy { CampaignPlay(director, catalog, dice, battle, recall) }

    fun read(id: CampaignId) = storage.load(id)?.let { decode(it).publicView(battle) }

    fun dispatch(id: CampaignId, command: CampaignCommand): Map<String, Any?> {
        val base = storage.load(id)
        val current = base?.let(::decode)
        if (command.repeatOf(current?.base)) return requireNotNull(current).publicView(battle)
        validateRevision(command, current?.base)
        val change: () -> CampaignSessionV2 = if (current == null) {
            val draft = CampaignSessionV2.upgrade(create(command), battle.armorTable)
            ({ draft })
        } else {
            require(command.seat == current.base.active)
            play.prepare(id, current, command)
        }
        return storage.transaction { tx ->
            val actual = tx.load(id)
            if (actual != base) return@transaction concurrentResult(actual, command)
            val result = change()
            write(tx, id, result, command, current?.base)
        }
    }

    private fun concurrentResult(actual: CampaignSave?, command: CampaignCommand): Map<String, Any?> {
        val saved = actual?.let(::decode)
        if (!command.repeatOf(saved?.base)) conflict()
        return requireNotNull(saved).publicView(battle)
    }

    private fun write(
        tx: CampaignTransaction,
        id: CampaignId,
        result: CampaignSessionV2,
        command: CampaignCommand,
        current: CampaignSessionV1?,
    ): Map<String, Any?> {
        val latest = result.base.copy(receipts = current?.receipts.orEmpty() + command.operation, lastDigest = command.digest())
        val save = CampaignSave(id, 1, format, pin, latest.revision, trialJson.writeValueAsString(result.copy(base = latest)))
        val view = decode(save).publicView(battle)
        tx.save(save, current?.revision)
        return view
    }

    private fun decode(save: CampaignSave): CampaignSessionV2 {
        require(save.saveSchemaVersion == 1 && save.pin == pin)
        val session = when (save.engineVersion) {
            "campaign-v1" -> CampaignSessionV2.upgrade(trialJson.readValue(save.payload, CampaignSessionV1::class.java), battle.armorTable)
            "campaign-v2" -> migrateCampaignV2(save.payload, battle)
            format -> trialJson.readValue(save.payload, CampaignSessionV2::class.java)
            else -> throw IllegalArgumentException("Unsupported campaign")
        }
        require(session.base.revision == save.stateVersion && session.base.receipts.isNotEmpty())
        session.validate(battle)
        return session
    }

    private fun create(cmd: CampaignCommand): CampaignSessionV1 {
        require(cmd.verb == CampaignVerb.CREATE)
        val party = trialJson.treeToValue(cmd.input, Company::class.java)
        require(party.starter == cmd.seat)
        return CampaignSessionV1.draft(party, director)
    }

    private fun validateRevision(command: CampaignCommand, current: CampaignSessionV1?) {
        if (command.expected != (current?.revision ?: 0L) || current?.receipts?.contains(command.operation) == true) conflict()
    }

    private fun conflict(): Nothing = throw StorageFailure.Conflict("Campaign revision or operation no longer matches")
}
