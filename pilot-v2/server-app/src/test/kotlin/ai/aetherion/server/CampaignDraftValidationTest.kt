package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignDraftValidationTest : CampaignRuntimeFixture() {
    private var proposal = draftNode().toString()
    private var calls = 0
    override val gm = StoryPort { role, _ ->
        require(role == StoryRole.ARCHITECT)
        calls++
        proposal
    }
    private fun snapshot(): List<Any?> {
        var result = emptyList<Any?>()
        useStore { result = listOf(it.load(base), it.gameId(base), it.history(base, 0L, Long.MAX_VALUE)) }
        return result
    }
    private fun rejectAll(command: CampaignCommand) {
        val before = snapshot()
        invalidDrafts().forEach { (reason, raw) ->
            proposal = raw
            assertThrows(StorageFailure.Unavailable::class.java, { run(command) }, reason)
            assertEquals(before, snapshot(), reason)
            assertEquals(emptyList<Int>(), faces.toList(), reason)
        }
    }

    @Test
    fun invalidCreateLeavesNoCampaignOrHistoryAndTheSameOperationCanRetry() {
        val command = cmd(CampaignVerb.CREATE, group)
        rejectAll(command)
        assertNull(snapshot()[0])
        assertNull(snapshot()[1])
        proposal = ensemble().toString()
        val accepted = run(command)
        revision++
        assertEquals(1L, accepted["revision"])
        val saved = snapshot()
        val beforeReplay = calls
        proposal = "invalid replay must never reach the model"
        assertEquals(accepted, run(command))
        assertEquals(beforeReplay, calls)
        assertEquals(saved, snapshot())
        assertEquals(accepted, run())
    }

    @Test
    fun invalidEditPreservesTheExactSaveHistoryUndoAndReceiptsUntilSuccessfulRetry() {
        val initial = send(CampaignVerb.CREATE, group)
        proposal = ensemble().put("place", "Воздушные сады").toString()
        val edited = send(CampaignVerb.EDIT, mapOf("premise" to "Сады над морем"))
        val command = cmd(CampaignVerb.EDIT, mapOf("premise" to "Подводный город"))
        rejectAll(command)
        assertEquals(edited, run())
        proposal = draftNode().put("place", "Подводная библиотека").toString()
        val accepted = run(command)
        revision++
        assertEquals(3L, accepted["revision"])
        val saved = snapshot()
        val beforeReplay = calls
        assertEquals(accepted, run(command))
        assertEquals(beforeReplay, calls)
        assertEquals(saved, snapshot())
        val undo = send(CampaignVerb.UNDO)
        assertEquals(edited["world"], undo["world"])
        assertEquals(edited["people"], undo["people"])
        assertEquals(initial["world"], send(CampaignVerb.UNDO)["world"])
    }

    @Test
    fun oneTwoAndThreeResidentsRemainLegalAcrossEditReopenUndoAndAcceptance() {
        val first = send(CampaignVerb.CREATE, group)
        assertEquals(1, (first["people"] as List<*>).size)
        val legal = listOf(
            ensemble().put("secondPerson", "").put("secondNeed", "").put("thirdPerson", "").put("thirdNeed", "") to 1,
            draftNode().put("secondPerson", "Иней").put("secondNeed", "Вернуть письмо") to 2,
            ensemble().put("thirdPerson", "").put("thirdNeed", "") to 2,
            ensemble() to 3,
        )
        legal.forEach { (node, count) ->
            proposal = node.toString()
            val view = send(CampaignVerb.EDIT, mapOf("premise" to "Другой замысел"))
            assertEquals(count, (view["people"] as List<*>).size)
            assertEquals(view, run())
        }
        assertEquals(2, (send(CampaignVerb.UNDO)["people"] as List<*>).size)
        assertEquals(2, (send(CampaignVerb.ACCEPT)["people"] as List<*>).size)
        assertEquals(CampaignPhase.PLAY, run()["phase"])
    }
}

private fun draftNode(): ObjectNode =
    trialJson.valueToTree(Setting("Верфь", "Яра", "Найти парус", "Тихий вечер", "Починить лодку", "Послушать песню"))

private fun ensemble(): ObjectNode = draftNode().put("secondPerson", "Иней").put("secondNeed", "Вернуть письмо")
    .put("thirdPerson", "Лада").put("thirdNeed", "Найти пристань")

private fun invalidDrafts(): List<Pair<String, String>> = buildList {
    listOf("", " ", "null", "{}", "[]", "true", "7", "\"world\"", "{").forEach { add("document $it" to it) }
    val plain = draftNode().toString()
    listOf("{}", "null", "[]", "trailing").forEach { add("trailing $it" to "$plain $it") }
    add("duplicate key" to plain.dropLast(1) + ",\"place\":\"Другое место\"}")
    draftNode().fieldNames().asSequence().forEach { field ->
        add("missing $field" to draftNode().also { it.remove(field) }.toString())
        invalidValues().forEach { value -> add("value $field $value" to draftNode().setValue(field, value)) }
    }
    listOf("hp", "ac", "dc", "roll", "damage", "slots", "state", "residents", "extra").forEach {
        add("unknown $it" to draftNode().put(it, "20").toString())
    }
    addAll(invalidNeighbours())
    add("same opportunities" to draftNode().put("side", "Починить лодку").toString())
    add("duplicate after normalization" to draftNode().put("side", "  ПОЧИНИТЬ   лодку").toString())
    add("oversized field" to draftNode().put("place", "я".repeat(601)).toString())
}

private fun invalidNeighbours(): List<Pair<String, String>> = buildList {
    listOf("secondPerson", "secondNeed", "thirdPerson", "thirdNeed").forEach { field ->
        add("partial pair $field" to ensemble().also { it.remove(field) }.toString())
        invalidValues().forEach { value -> add("neighbour $field $value" to ensemble().setValue(field, value)) }
    }
    add("third without second" to draftNode().put("thirdPerson", "Лада").put("thirdNeed", "Найти пристань").toString())
    add("empty second before third" to ensemble().put("secondPerson", "").put("secondNeed", "").toString())
    add("duplicate neighbour key" to ensemble().toString().dropLast(1) + ",\"secondNeed\":\"Другая цель\"}")
    add("duplicate resident" to ensemble().put("secondPerson", " яРА ").toString())
}

private fun invalidValues(): List<Any?> = listOf(
    null, 0, false, emptyList<String>(), emptyMap<String, String>(), "", " ",
    "null", " Unknown ", "нет данных", "Неизвестно.", "—", "???",
    "\u00a0", "\u200b", "\u034f", "\u2800", "\u3164", "\ufe0f", "\n",
)

private fun ObjectNode.setValue(field: String, value: Any?): String =
    also { it.set<com.fasterxml.jackson.databind.JsonNode>(field, trialJson.valueToTree(value)) }.toString()
