package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSecondWindSpeechTest : CampaignRuntimeFixture() {
    @Test
    fun modelProposalOnlyClarifiesAndExplicitBattleOrderIsIdempotentAfterReload() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(20, 1))
        val start = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertTrue("SECOND_WIND" in ((start["battle"] as Map<*, *>)["legal"] as List<*>))
        action = "SECOND_WIND"
        faces.add(6)
        val asked = say("Использую Второе дыхание")
        val answer = asked["answer"] as Narration
        assertEquals(NarrationKind.ASK, answer.kind)
        assertTrue("Второе дыхание" in answer.reply)
        assertEquals(start["battle"], asked["battle"])
        assertEquals(start["runtime"], asked["runtime"])
        assertEquals(listOf(6), faces.toList())
        assertEquals(asked, run())
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND"))
        val healed = send(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND"))
        assertEquals(0, (healed["battle"] as Map<*, *>)["healed"])
        val resources = (healed["runtime"] as Map<*, *>)["resources"] as List<*>
        assertEquals(1, resources.map { it as Map<*, *> }.single { it["pool"] == Pool.SECOND_WIND.name }["left"])
        assertEquals(healed, run(command))
        assertEquals(healed, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun spuriousNegotiationOnDeclineOrQuestionNeverTakesOverTheTurn() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(20, 1))
        val start = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val examples = listOf(
            "PARLEY:resident:opening" to "Не трачу Второе дыхание. Пока просто думаю.",
            "PEACE:resident:opening" to "I use Second Wind to recover.",
            "SECOND_WIND" to "Не использую Второе дыхание",
            "SECOND_WIND" to "Могу я воспользоваться вторым дыханием?",
            "SECOND_WIND" to "Don't use Second Wind.",
        )
        for ((suggestion, words) in examples) {
            action = suggestion
            val asked = say(words)
            assertEquals(NarrationKind.ASK, (asked["answer"] as Narration).kind)
            assertEquals(start["battle"], asked["battle"])
            assertEquals(start["runtime"], asked["runtime"])
            assertEquals(null, asked["parley"])
            assertTrue(faces.isEmpty())
        }
    }
}
