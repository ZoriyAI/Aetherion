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
        val port = JevAdvisor(local, JevTactics, true) { body ->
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
        val port = JevAdvisor(gm, JevTactics, true) { throw AssertionError("unexpected call") }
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
        val valid = JevAdvisor(gm, JevTactics, true) { answer.toByteArray() }
        assertTrue("tacticalAdvice" in valid.propose(StoryRole.TACTIC, duel))
        val invalid = listOf(
            "null", "{", answer + answer, answer.replace("20261216", "other"),
            answer.replace("0.98", "1.1"), answer.replace("0.98", "\"1\""), answer.replace("safety1", "invented"),
            answer.replace("0.98", "0.69").replace("0.70", "0.69"), answer.replace("pressure1", "pressure0"),
            answer.replace("0.98", "1.000000000000000001"), answer.replace("0.2", "-1e-500"),
            answer.replace("0.98", "0.699999999999999999").replace("0.70", "0.69"),
            answer.replace("0.2", "-1"), answer.replace("\"type\":\"noul\"", "\"type\":\"score\""),
        )
        for (response in invalid) {
            val port = JevAdvisor(gm, JevTactics, true) { response.toByteArray() }
            assertEquals(duel, port.propose(StoryRole.TACTIC, duel))
        }
    }

    @Test
    fun distinctApproachTargetsDoNotCollapseIntoDistanceBlindAdvice() {
        val scene = duel.replace(
            "\"STRIKE\",\"DISENGAGE\"",
            "\"APPROACH:p1\",\"APPROACH:p2\",\"STRIKE:p1\",\"DISENGAGE\"",
        )
        var calls = 0
        val port = JevAdvisor(gm, JevTactics, true) {
            calls++
            null
        }
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        assertEquals(0, calls)
    }

    @Test
    fun questionsBindScoresToTheSameManeuverEvenWhenTheResponseOrderChanges() {
        val port = JevAdvisor(gm, JevTactics, true) { body ->
            val questions = trialJson.readTree(body)["questions"]
            assertEquals("noul", questions["pressure0"]["type"].asText())
            assertTrue(questions["safety1"]["instructions"].asText().startsWith("Does option k1 "))
            val original = trialJson.readTree(answer)
            val reversed = original["answers"].fields().asSequence().toList().reversed().associate { it.key to it.value }
            trialJson.writeValueAsBytes(mapOf("model" to original["model"], "answers" to reversed))
        }
        val context = duel.replace("\"STRIKE\",\"DISENGAGE\"", "\"DISENGAGE\",\"STRIKE\"")
        val advice = trialJson.readTree(port.propose(StoryRole.TACTIC, context))["tacticalAdvice"]
        assertEquals(listOf("STRIKE"), advice["pressure"].map { it.asText() })
        assertEquals(listOf("DISENGAGE"), advice["safety"].map { it.asText() })
    }

    @Test
    fun localFailureIsNotRetriedOrOverridden() {
        var count = 0
        val broken = StoryPort { _, _ ->
            count++
            error("unavailable")
        }
        val port = JevAdvisor(broken, JevTactics, true) { answer.toByteArray() }
        assertThrows(IllegalStateException::class.java) { port.propose(StoryRole.TACTIC, duel) }
        assertEquals(1, count)
    }
}
