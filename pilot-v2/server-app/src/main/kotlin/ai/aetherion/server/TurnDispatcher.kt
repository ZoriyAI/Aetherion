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

internal enum class CampaignVerb { CREATE, EDIT, UNDO, REJECT, ACCEPT, SPEAK, PASS, REVEAL, CANCEL, SHEET, ROLL }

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
    private val format = "campaign-v1"

    fun read(id: CampaignId) = storage.load(id)?.let { decode(it).publicView() }

    fun dispatch(id: CampaignId, command: CampaignCommand): Map<String, Any?> {
        val base = storage.load(id)
        val current = base?.let(::decode)
        if (command.repeatOf(current)) return requireNotNull(current).publicView()
        validateRevision(command, current)
        val change = when {
            current == null -> create(command)
            command.verb == CampaignVerb.ROLL -> null
            else -> advance(id, current, command)
        }
        return storage.transaction { tx ->
            val actual = tx.load(id)
            if (actual != base) return@transaction concurrentResult(actual, command)
            val result = change ?: roll(requireNotNull(current), command)
            write(tx, id, result, command, current)
        }
    }

    private fun concurrentResult(actual: CampaignSave?, command: CampaignCommand): Map<String, Any?> {
        val saved = actual?.let(::decode)
        if (!command.repeatOf(saved)) conflict()
        return requireNotNull(saved).publicView()
    }

    private fun roll(current: CampaignSessionV1, command: CampaignCommand): CampaignSessionV1 {
        require(current.phase == CampaignPhase.PLAY && current.active == command.seat)
        command.fields()
        return current.roll(catalog, dice)
    }

    private fun write(
        tx: CampaignTransaction,
        id: CampaignId,
        result: CampaignSessionV1,
        command: CampaignCommand,
        current: CampaignSessionV1?,
    ): Map<String, Any?> {
        val next = result.copy(receipts = current?.receipts.orEmpty() + command.operation, lastDigest = command.digest())
        val save = CampaignSave(id, 1, format, pin, next.revision, trialJson.writeValueAsString(next))
        val view = decode(save).publicView()
        tx.save(save, current?.revision)
        return view
    }

    private fun decode(save: CampaignSave): CampaignSessionV1 {
        require(save.engineVersion == format && save.saveSchemaVersion == 1 && save.pin == pin)
        val session = trialJson.readValue(save.payload, CampaignSessionV1::class.java)
        require(session.revision == save.stateVersion && session.receipts.isNotEmpty())
        return session
    }

    private fun create(cmd: CampaignCommand): CampaignSessionV1 {
        require(cmd.verb == CampaignVerb.CREATE)
        val party = trialJson.treeToValue(cmd.input, Company::class.java)
        require(party.starter == cmd.seat)
        return CampaignSessionV1.draft(party, director)
    }

    private fun advance(id: CampaignId, current: CampaignSessionV1, cmd: CampaignCommand): CampaignSessionV1 {
        require(cmd.seat == current.active)
        if (current.phase == CampaignPhase.DRAFT || current.phase == CampaignPhase.REJECTED) return revise(current, cmd, director)
        if (current.phase == CampaignPhase.HANDOFF) {
            require(cmd.verb == CampaignVerb.REVEAL)
            cmd.fields()
            return current.copy(phase = CampaignPhase.PLAY)
        }
        if (cmd.verb == CampaignVerb.PASS) {
            cmd.fields("next")
            val next = cmd.text("next")
            require(next != current.active && current.pending == null)
            return current.copy(phase = CampaignPhase.HANDOFF, active = next, answer = null, lastRoll = null)
        }
        if (cmd.verb == CampaignVerb.CANCEL) {
            cmd.fields()
            require(current.pending != null)
            return current.copy(answer = null, pending = null, plan = null)
        }
        if (cmd.verb == CampaignVerb.SHEET) {
            require(current.active !in current.sheets && current.plan == null)
            val sheet = trialJson.treeToValue(cmd.input, CharacterSheetInput::class.java)
            return current.copy(sheets = current.sheets + (current.active to sheet))
        }
        return speak(id, current, cmd)
    }

    private fun speak(id: CampaignId, current: CampaignSessionV1, cmd: CampaignCommand): CampaignSessionV1 {
        require(cmd.verb == CampaignVerb.SPEAK)
        cmd.fields("line", "confirmed")
        val line = trialJson.treeToValue(cmd.input.get("line"), HeroLine::class.java)
        require(cmd.input.path("confirmed").isBoolean)
        require(line.kind == MoveKind.QUESTION || cmd.input.path("confirmed").booleanValue())
        require(line.seat == current.active)
        val journal = current.story.history.dropLast(6)
        val recalled = try {
            recall?.search(id, line, journal).orEmpty().filter { it in journal }.take(2)
        } catch (_: Exception) {
            emptyList()
        }
        return current.play(line, director, recalled)
    }

    private fun validateRevision(command: CampaignCommand, current: CampaignSessionV1?) {
        if (command.expected != (current?.revision ?: 0L) || current?.receipts?.contains(command.operation) == true) conflict()
    }

    private fun conflict(): Nothing = throw StorageFailure.Conflict("Campaign revision or operation no longer matches")
}
