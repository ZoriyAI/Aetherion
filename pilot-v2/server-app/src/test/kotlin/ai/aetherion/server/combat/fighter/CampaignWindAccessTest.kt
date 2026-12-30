package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignWindAccessTest : CampaignRuntimeFixture() {
    @Test
    fun fighterStartsWithTwoUsesAndCanUseTheFeatureWithoutAHitDie() {
        launch()
        val initial = run()
        assertEquals(true, initial["canSecondWind"])
        assertEquals(2, uses(initial))
        faces.add(9)
        val attempt = cmd(CampaignVerb.valueOf("SECOND_WIND"))
        val result = run(attempt)
        assertEquals(1, uses(result))
        assertEquals(mapOf("face" to 9, "healed" to 0), result["windResult"])
        assertEquals(result, run(attempt))
        assertTrue(faces.isEmpty())
        val before = initial["runtime"] as Map<*, *>
        val after = result["runtime"] as Map<*, *>
        assertEquals(before["availableHitDice"], after["availableHitDice"])
        assertEquals(initial["minute"], result["minute"])
        assertEquals(initial["recent"], result["recent"])
    }

    private fun uses(view: Map<String, Any?>): Int {
        val runtime = view["runtime"] as Map<*, *>
        val pools = runtime["resources"] as List<*>
        return pools.filterIsInstance<Map<*, *>>().single { it["pool"] == "SECOND_WIND" }["left"] as Int
    }
}
