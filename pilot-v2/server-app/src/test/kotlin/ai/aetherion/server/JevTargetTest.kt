package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class JevTargetTest {
    private val gm = StoryPort { _, context -> context }

    private fun scene(moves: List<String>, players: Map<String, Boolean>?) = trialJson.writeValueAsString(
        mapOf(
            "current" to null,
            "battle" to mapOf(
                "next" to "npc",
                "reaction" to false,
                "ended" to false,
                "distance" to 5,
                "legal" to moves + "DISENGAGE",
                "members" to players?.plus("resident:second" to false)?.map { (id, down) ->
                    mapOf("id" to id, "down" to down, "name" to "private name")
                },
            ),
        ),
    )

    @Test
    fun theNearestFoeMayBeDifferentEvenIfOnlyOneMoveHasSurvivedLocalFiltering() {
        val both = mapOf("p1" to false, "p2" to false)
        val port = JevAdvisor(gm, JevTactics, true) { throw AssertionError("ambiguous movement must stay local") }
        for ((orders, players) in listOf(
            listOf("RETREAT:p1", "RETREAT:p2") to both,
            listOf("STRIKE:p1", "APPROACH:p2") to both,
            listOf("APPROACH:p2") to both,
            listOf("RETREAT:p1") to both.plus("p1" to true),
            listOf("APPROACH:p2") to mapOf("p1" to false),
            listOf("APPROACH:p1") to null,
            listOf("APPROACH:p1") to mapOf("p1" to true),
            listOf("RETREAT:p1", "STRIKE:p2") to both.plus("p2" to true),
        )) {
            for (order in listOf(orders, orders.reversed())) {
                val original = scene(order, players)
                assertEquals(original, port.propose(StoryRole.TACTIC, original))
            }
        }
    }

    @Test
    fun aSingleLivingFoeNeedsNoIdentifierOutsideTheServer() {
        var calls = 0
        val port = JevAdvisor(gm, JevTactics, true) { body ->
            calls++
            val text = body.decodeToString()
            for (sensitive in listOf("p1", "p2", "private name", "resident", "members")) assertFalse(sensitive in text)
            assertTrue("toward" in text)
            null
        }
        val original = scene(listOf("APPROACH:p2", "RETREAT:resident:second"), mapOf("p1" to true, "p2" to false))
        assertEquals(original, port.propose(StoryRole.TACTIC, original))
        assertEquals(1, calls)
    }
}
