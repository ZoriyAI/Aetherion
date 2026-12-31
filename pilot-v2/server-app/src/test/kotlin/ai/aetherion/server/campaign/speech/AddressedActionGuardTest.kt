package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Decline ambiguous requests and invalid saved links before they can be displayed or spoken. */
internal class AddressedActionGuardTest : CompanionSpeechFixture() {
    @Test
    fun aMentionOrMultipleListenersCannotNameOneRecipient() {
        assemble(3)
        listOf("Герой 2 ушёл, проверяю следы.", "Герой 2, Герой 3, ждите! Открываю дверь.", "Герой 2 is checking. I look around.")
            .forEach { words ->
                say(words)
                assertNull(saved().remarks)
            }
    }

    @Test
    fun clearCallIsRequiredEvenWhenTheModelWouldChooseWords() {
        assemble(3)
        scope = "WORDS"
        say("Герой 2, Герой 3, вы со мной?")
        assertNull(saved().remarks)
        val original = saved()
        val scene = original.residents.copy(neighbours = listOf(Neighbour("Герой 2", "Нужен кров")))
        val line = HeroLine(who, MoveKind.FREE, null, "Герой 2, стой! Я проверяю выход.")
        assertNull(CompanionSpeech.actionSeat(original.copy(residents = scene), line, clarification = false))
    }

    @Test
    fun restoreRejectsMalformedAndCrossSeatActionReferences() {
        assemble(3)
        say("Герой 2, слушай. Я поднимаю доску.")
        val state = saved()
        val note = requireNotNull(state.remarks).single()
        assertTrue(trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(note).path("withAction").asBoolean())
        assertThrows(IllegalArgumentException::class.java) {
            state.copy(remarks = listOf(note.copy(addressedTo = "p3"))).validateRemarks()
        }
        listOf("false", "null", "1", "\"true\"").forEach { value ->
            val raw = """{"position":0,"addressedTo":"p2","withAction":$value}"""
            assertThrows(Exception::class.java) { trialJson.readValue(raw, PublicRemark::class.java) }
        }
    }
}
