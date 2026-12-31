package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A short addressee clarification cannot silently replace the first part of an unresolved move. */
internal class CompanionPendingIntentTest : CompanionContextFixture() {
    private val scopes = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ACCOUNT_REVIEW && trialJson.readTree(context).has("scopeOnly")) {
            val data = trialJson.readTree(context)
            scopes.add(data)
            val result = if (data.has("pendingWords")) "PLAY" else "WORDS"
            trialJson.writeValueAsString(mapOf("scope" to result))
        } else {
            super.gm.propose(role, context)
        }
    }

    @Test
    fun aDictatedAnswerKeepsTheUnresolvedActionAndItsOutcome() {
        resolve("Герой 2. Видишь след?")
    }

    @Test
    fun quotedSpeechCannotDiscardAnEarlierActionDuringClarification() {
        resolve("«Герой 2, видишь след?»")
    }

    @Test
    fun comparisonOfAShortAnswerCannotConsumeTheActionBeingClarified() {
        assemble(3)
        say("«Герой 2, я называю север. Какой твой выбор?»")
        passTo("p2")
        val first = "Проверяю тропу и выбираю юг. Совпало?"
        activity = ActivityOffer("ASK", "Какую тропу вы проверяете?")
        assertTrue(say(first)["pending"] != null)
        send(CampaignVerb.CONTINUE)
        activity = ActivityOffer("NONE", "")
        comparison = """{"kind":"DIFFERENT","first":"север","second":"Юг"}"""
        sent.clear()
        say("Юг. Совпало?")
        assertEquals(first, sent[StoryRole.GM]?.at("/clarification/original/words")?.asText())
        assertEquals(setOf(0), saved().statementPositions())
        assertEquals("На стене видна отметина.", saved().base.story.history.last().gm.development)
    }

    private fun resolve(reply: String) {
        assemble(3)
        val intent = "Отвожу занавеску и зову спутника."
        activity = ActivityOffer("ASK", "Кого зовёте?")
        say(intent)
        assertTrue(saved().base.story.history.isEmpty())
        send(CampaignVerb.CONTINUE)
        activity = ActivityOffer("NONE", "")
        val line = HeroLine(who, MoveKind.FREE, null, reply)
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        val result = run(command)
        revision++
        assertEquals(result, run(command))
        val scope = scopes.single()
        assertEquals(listOf(intent), scope.path("pendingWords").map { it.asText() })
        assertEquals(reply, scope.path("current").asText())
        assertEquals(setOf("pendingWords", "current", "companion", "scopeOnly"), scope.fieldNames().asSequence().toSet())
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.GM)) {
            assertEquals(intent, sent.getValue(role).at("/clarification/original/words").asText())
        }
        val game = saved()
        assertNull(game.base.pending)
        val outcome = game.base.story.history.single()
        assertEquals("На стене видна отметина.", outcome.gm.development)
        assertEquals("p2", game.remarks?.single()?.addressedTo)
        passTo("p3")
        assertFalse("addressedBy" in run())
        assertEquals(listOf(outcome), run()["recent"])
        assertEquals(game.base.story.history, saved().base.story.history)
    }
}
