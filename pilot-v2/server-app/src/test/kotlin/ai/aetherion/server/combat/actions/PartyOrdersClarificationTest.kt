package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyOrdersClarificationTest : PartyTacticsFixture() {
    @Test
    fun `clarification names non-targeted party battle orders explicitly`() {
        assemble(1)
        faces.addAll(listOf(20, 1))
        invite("resident:second")

        val before = saved().party
        action = "DISENGAGE"
        say("Использую Отход")
        val disengageReply = saved().base.answer?.reply.orEmpty()
        assertTrue(disengageReply.contains("Отход"), "Expected DISENGAGE name in reply, got: $disengageReply")

        action = "END_TURN"
        say("Завершаю ход")
        val endTurnReply = saved().base.answer?.reply.orEmpty()
        assertTrue(endTurnReply.contains("Завершить ход"), "Expected END_TURN name in reply, got: $endTurnReply")
        assertEquals(before, saved().party)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun standHasNoTargetAndUnresolvedTargetsCannotBecomeActions() {
        assertTrue(partyPrompt("STAND") { error("Unexpected target lookup") }.contains("Встать"))
        for (value in listOf(null, "", "  ")) {
            assertEquals("Уточните действие и цель.", partyPrompt("STRIKE:resident:second") { value })
        }
        assertEquals("Уточните действие и цель.", partyPrompt("UNKNOWN") { error("unknown") })
    }

    @Test
    fun namesAndResourceCostsSurviveSpellAndResidentLookup() {
        val costs = mapOf(
            "HEALING_WORD" to "бонусного действия и ячейки",
            "FIRE_BOLT" to "без ячейки",
            "ELDRITCH_BLAST" to "Потусторонний разряд с расходом действия без ячейки",
            "POISON_SPRAY" to "Ядовитые брызги с расходом действия без ячейки",
            "SACRED_FLAME" to "без ячейки, спасбросок Ловкости",
            "CURE" to "действия и ячейки",
        )
        for ((spell, cost) in costs) {
            val reply = partyPrompt("$spell:resident:second") { if (it == "resident:second") "Лев" else null }
            assertTrue(cost in reply && "Лев" in reply)
        }
    }
}
