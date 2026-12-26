package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class JevTacticsTest {
    private val gm = StoryPort { _, context -> context }
    private val duel = """{"current":null,"battle":{"next":"npc","reaction":false,"ended":false,"distance":5,
        "legal":["STRIKE","DISENGAGE"]}}"""
    private val answer = """{"model":"typesafe/jev-1.16-20261216","answers":{
        "pressure0":{"type":"noul","noul":0.98},"pressure1":{"type":"noul","noul":0.1},
        "safety0":{"type":"noul","noul":0.2},"safety1":{"type":"noul","noul":0.70}}}"""

    @Test
    fun advisoryIsLocalOnlyAndTheGmCanChooseAnotherLegalOrder() {
        val scene = duel.replace("\"STRIKE\"", "\"STRIKE:p1\",\"STRIKE:p2\",\"APPROACH:resident:second\",\"TRUCE\"")
            .replace("\"current\":null", """"person":"Secret","need":"Secret","recent":["Secret"],"current":null""")
        var calls = 0
        val local = StoryPort { _, context ->
            val view = trialJson.readTree(context)
            assertEquals(trialJson.readTree(scene)["battle"], view["battle"])
            assertEquals("STRIKE", view.at("/tacticalAdvice/pressure/0").asText())
            assertEquals("DISENGAGE", view.at("/tacticalAdvice/safety/0").asText())
            assertFalse("injected" in context)
            "TRUCE"
        }
        val port = JevTactics(local) { body ->
            calls++
            val request = trialJson.readTree(body)
            assertEquals(JEV_MODEL, request["model"].asText())
            assertEquals(4, request["questions"].size())
            for (hidden in listOf("Secret", "TRUCE", "p1", "p2", "resident", "toward", "recent")) {
                assertFalse(hidden in request.toString())
            }
            answer.replaceFirst("{", """{"ignore":"injected",""").toByteArray()
        }
        assertEquals("TRUCE", port.propose(StoryRole.TACTIC, scene))
        assertEquals(1, calls)
    }

    @Test
    fun noCallForSpeechReactionsForcedChecksOrSingleOption() {
        val port = JevTactics(gm) { throw AssertionError("unexpected call") }
        for (context in listOf(
            duel.replace("null", """{"words":"secret"}"""),
            duel.replace("npc", "p1"),
            duel.replace("false", "true"),
            duel.replace("\"reaction\":false", "\"reaction\":true"),
            duel.replace("\"ended\":false", "\"ended\":true"),
            duel.replace("STRIKE", "END_TURN"),
            duel.replace("STRIKE", "DEATH_SAVE").replace("DISENGAGE", "CONCENTRATION_SAVE"),
            duel.replace("STRIKE", "STRIKE:resident:second"),
        )) {
            assertEquals(context, port.propose(StoryRole.TACTIC, context))
        }
        assertEquals(duel, port.propose(StoryRole.GM, duel))
    }

    @Test
    fun abstainOnUncertainIncompleteOrInvalidAnswersWithoutLeakingAnyAdvice() {
        val valid = JevTactics(gm) { answer.toByteArray() }
        assertTrue("tacticalAdvice" in valid.propose(StoryRole.TACTIC, duel))
        val invalid = listOf(
            "null", "{", answer + answer, answer.replace("20261216", "other"),
            answer.replace("0.98", "1.1"), answer.replace("0.98", "\"1\""), answer.replace("safety1", "invented"),
            answer.replace("0.98", "0.69").replace("0.70", "0.69"), answer.replace("pressure1", "pressure0"),
            answer.replace("0.2", "-1"), answer.replace("\"type\":\"noul\"", "\"type\":\"score\""),
        )
        for (response in invalid) {
            val port = JevTactics(gm) { response.toByteArray() }
            assertEquals(duel, port.propose(StoryRole.TACTIC, duel))
        }
    }

    @Test
    fun localFailureIsNotRetriedOrOverridden() {
        var count = 0
        val broken = StoryPort { _, _ ->
            count++
            error("unavailable")
        }
        val port = JevTactics(broken) { answer.toByteArray() }
        assertThrows(IllegalStateException::class.java) { port.propose(StoryRole.TACTIC, duel) }
        assertEquals(1, count)
    }
}
