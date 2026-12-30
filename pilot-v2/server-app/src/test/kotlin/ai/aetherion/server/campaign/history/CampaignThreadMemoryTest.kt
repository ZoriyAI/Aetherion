package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/** The projection survives handoff and journal restore without carrying another player's words. */
internal class CampaignThreadMemoryTest : CampaignPartyFixture() {
    private val prompts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ARCHITECT) {
            super.gm.propose(role, context)
        } else {
            assertEquals(StoryRole.GM, role)
            prompts.add(trialJson.readTree(context))
            val number = prompts.size
            trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Отблеск $number.", "Тень $number."))
        }
    }

    @Test
    fun sixDecisionsShareOnlyRecentObservationsAcrossSeatsAndRetries() {
        assemble(count = 3)
        val start = saved()
        for (seat in listOf("p1", "p2", "p3")) {
            if (seat != who) {
                send(CampaignVerb.PASS, mapOf("next" to seat))
                reveal(seat)
            }
            for (thread in ThreadName.entries) {
                verifyDecision(seat, thread)
                val after = saved()
                assertEquals(start.minute, after.minute)
                assertEquals(start.actors, after.actors)
            }
        }
    }

    private fun verifyDecision(seat: String, thread: ThreadName) {
        val count = prompts.size
        val line = HeroLine(seat, MoveKind.DECLINE, thread, "Выбор $count")
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        val receipt = run(command)
        revision++
        assertEquals(receipt, run(command))
        assertEquals(count + 1, prompts.size)
        val context = prompts.last()
        val expected = (1..count).toList().takeLast(4)
        val notes = context.path("priorObservations")
        assertEquals(expected.map { "Отблеск $it." }, notes.map { it["reply"].asText() })
        assertEquals(expected.map { "Тень $it." }, notes.map { it["development"].asText() })
        notes.forEach { assertEquals(setOf("reply", "development"), it.fieldNames().asSequence().toSet()) }
        assertFalse((0 until count).any { "Выбор $it" in context.toString() })
    }

    @Test
    fun interveningFreeSceneEndsTheSequenceWithoutQuotingIt() {
        assemble()
        val state = saved()
        val decision = HeroLine(who, MoveKind.FOLLOW, ThreadName.SIDE, "Согласие")
        val free = HeroLine(who, MoveKind.FREE, null, "Иная сцена")
        val past = Narration(NarrationKind.SCENE, "Давний ответ", "Другой двор")
        val story = state.base.story.copy(history = listOf(Exchange(decision, past), Exchange(free, past)))
        val context = CampaignThreadReaction.context(state.copy(base = state.base.copy(story = story)), decision)
        assertFalse("Давний ответ" in context || "Иная сцена" in context || "priorObservations" in context)
    }
}
