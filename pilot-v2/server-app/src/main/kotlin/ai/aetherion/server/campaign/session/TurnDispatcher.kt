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
    REST_STEP,
    REST_RESUME,
    REST_STOP,
    REST_SPEND,
    REST_FINISH,
    NPC_STEP,
    BATTLE,
    REACT,
    CONTINUE,
    WAIT_FOR_RECOVERY,
    GEAR,
    FINALE,
    GROWTH,
    RAGE,
    EXTEND_RAGE,
    SECOND_WIND,
    LAY_ON_HANDS,
    TACTICAL_MIND,
    BARDIC_INSPIRATION,
    BARDIC_DECISION,
    FONT_OF_INSPIRATION,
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

    fun acknowledgedBy(current: CampaignSessionV1): Boolean {
        if (verb != CampaignVerb.SPEAK || current.phase != CampaignPhase.PLAY || seat != current.active) return false
        return expected == current.revision - 1 && repeatOf(current)
    }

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
    private val audit: DraftAudit = DraftAudit.NONE,
) {
    private val format = "campaign-v5"
    private val battle by lazy { CampaignBattle(catalog, dice) }
    private val play by lazy { CampaignPlay(director, catalog, dice, battle, recall, audit, storage) }

    fun read(id: CampaignId, page: PersonalPageRequest? = null, speech: CampaignCommand? = null): Map<String, Any?>? {
        val game = storage.load(id)?.let(::checkedSnapshot)
        if (page != null) {
            if (game?.finale != null) conflict()
            page.check(game?.base ?: conflict())
        }
        val view = game?.publicView(battle, page) ?: return null
        return if (speech != null && speech.acknowledgedBy(game.base)) view + ("speechReceived" to true) else view
    }

    private fun verifiedSnapshot(save: CampaignSave): CampaignSessionV2 {
        val raw = decode(save)
        CampaignChronicle.verifySnapshot(storage, save.campaignId, raw)
        return raw
    }

    private fun checkedSnapshot(save: CampaignSave) = CampaignPurchasePrivacy.restore(storage, save.campaignId, verifiedSnapshot(save))

    fun dispatch(id: CampaignId, command: CampaignCommand): Map<String, Any?> {
        val base = storage.load(id)
        val raw = base?.let(::verifiedSnapshot)
        val current = raw?.let { CampaignPurchasePrivacy.restore(storage, id, it) }
        if (command.repeatOf(current?.base)) return requireNotNull(current).publicView(battle)
        validateRevision(command, current?.base)
        val change: () -> CampaignSessionV2 = if (current == null) {
            val draft = create(command)
            ({ draft })
        } else {
            require(command.seat == current.base.active)
            play.prepare(id, current, command)
        }
        return storage.transaction { tx ->
            val actual = tx.load(id)
            if (actual != base) return@transaction concurrentResult(tx, actual, command)
            val result = change()
            write(tx, id, result, command, raw)
        }
    }

    private fun concurrentResult(tx: CampaignTransaction, actual: CampaignSave?, command: CampaignCommand): Map<String, Any?> {
        val saved = actual?.let { CampaignPurchasePrivacy.restore(tx, it.campaignId, decode(it)) }
        if (!command.repeatOf(saved?.base)) conflict()
        return requireNotNull(saved).publicView(battle)
    }

    private fun write(
        tx: CampaignTransaction,
        id: CampaignId,
        result: CampaignSessionV2,
        command: CampaignCommand,
        current: CampaignSessionV2?,
    ): Map<String, Any?> {
        val latest = result.base.copy(receipts = current?.base?.receipts.orEmpty() + command.operation, lastDigest = command.digest())
        val continued = if (command.verb == CampaignVerb.CONTINUE) SessionContext(latest.revision, result.minute) else result.sessionContext
        val played = result.copy(base = latest, sessionContext = continued)
            .settleRecovery(command.verb, battle, dice)
            .settleWork(latest.revision)
        val changed = played.retainAddress(current, command.verb).collectGrowthEvidence(current, command.verb)
        val ready = changed.copy(actionTerm = changed.appliedTerm(current, command)).settleRage(current, command)
        val save = CampaignSave(id, 1, format, pin, latest.revision, CampaignDelta.encodeCurrent(ready))
        val after = decode(save)
        val view = after.publicView(battle)
        CampaignChronicle.commit(tx, save, command, current, after)
        return view
    }

    private fun decode(save: CampaignSave): CampaignSessionV2 {
        require(save.saveSchemaVersion == 1 && save.pin == pin)
        val session = when (save.engineVersion) {
            "campaign-v1" -> CampaignSessionV2.upgrade(trialJson.readValue(save.payload, CampaignSessionV1::class.java), battle.armorTable)
            "campaign-v2", "campaign-v3" -> migrateCampaign(save, battle)
            "campaign-v4" -> readPreParty(trialJson.readValue(save.payload, com.fasterxml.jackson.databind.node.ObjectNode::class.java))
            format -> CampaignDelta.decodeCurrent(save.payload)
            else -> throw IllegalArgumentException("Unsupported campaign")
        }
        require(session.base.revision == save.stateVersion && session.base.receipts.isNotEmpty())
        session.validate(battle)
        return session
    }

    private fun create(cmd: CampaignCommand): CampaignSessionV2 {
        require(cmd.verb == CampaignVerb.CREATE)
        val party = trialJson.treeToValue(cmd.input, Company::class.java)
        require(party.starter == cmd.seat)
        return campaignDraft(party, director, audit = audit)
    }

    private fun validateRevision(command: CampaignCommand, current: CampaignSessionV1?) {
        if (command.expected != (current?.revision ?: 0L) || current?.receipts?.contains(command.operation) == true) conflict()
    }

    private fun conflict(): Nothing = throw StorageFailure.Conflict("Campaign revision or operation no longer matches")
}
