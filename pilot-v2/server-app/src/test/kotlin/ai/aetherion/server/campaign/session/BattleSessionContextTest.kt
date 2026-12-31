package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** A question asked on a hero's combat turn must cross the same session boundary as ordinary speech. */
internal class BattleSessionContextTest : CampaignPartyFixture() {
    private val questions = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        when {
            role == StoryRole.GM && trialJson.readTree(context).has("battle") -> {
                questions.add(trialJson.readTree(context))
                trialJson.writeValueAsString(Narration(NarrationKind.ANSWER, "Бой продолжается.", ""))
            }
            else -> super.gm.propose(role, context)
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = [true, false])
    fun continuedQuestionPreservesCombatAndNeverReplaysInference(duel: Boolean) {
        openBattle(duel)
        val input = mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "Чей сейчас ход?"))
        send(CampaignVerb.SPEAK, input)
        assertFalse(questions.single().has("sessionContext"))
        send(CampaignVerb.CONTINUE)
        val before = saved()
        val command = cmd(CampaignVerb.SPEAK, input)
        val result = send(CampaignVerb.SPEAK, input)
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(2, questions.size)
        assertSessionContext(questions.last(), requireNotNull(before.sessionContext))
        assertTrue(questions.last().required("answeredBeforeBreak").booleanValue())
        assertEquals("Бой продолжается.", questions.last().at("/priorAnswerBeforeBreak/reply").textValue())
        assertFalse(questions.last().has("priorSeatReply"))
        val after = saved()
        val personal = requireNotNull(after.seatReplies).getValue(who)
        assertEquals(after.base.revision, personal.atRevision)
        assertEquals("Бой продолжается.", personal.reply)
        assertEquals(before.battle, after.battle)
        assertEquals(before.party, after.party)
        assertEquals(before.actors, after.actors)
        assertEquals(before.minute, after.minute)
        assertTrue(faces.isEmpty())
    }

    private fun openBattle(duel: Boolean) {
        if (duel) {
            assemble(1)
            say("Вызываю Дину на поединок")
            faces.addAll(listOf(19, 2))
            send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        } else {
            assemble(2)
            invite()
            reveal("p2")
            faces.addAll(listOf(20, 10, 1))
            join()
            reveal("p1")
        }
        assertEquals(duel, saved().battle != null)
    }
}
