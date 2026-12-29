package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Each command reopens SQLite. A paid strike and a paid move must debit one shared, durable balance. */
internal class CampaignMonkFocusContinuityTest : CampaignMonkStrikeFixture() {
    @Test
    fun retryFollowAndFreeMovementNeverRechargeAnExhaustedPool() {
        prepareStrikes()
        strikeBattle()
        val flurry = cmd(CampaignVerb.BATTLE, mapOf("order" to "FLURRY_DEX_FIXED"))
        val first = miss("FLURRY_DEX_FIXED")
        assertRetryAndStale(flurry, first)
        assertEquals(1, left(Pool.FOCUS, miss("FOLLOW_DEX_FIXED")))
        order("END_TURN")
        npc("END_TURN")

        val wind = cmd(CampaignVerb.BATTLE, mapOf("order" to "STEP_OF_WIND_FOCUS"))
        val moved = order("STEP_OF_WIND_FOCUS")
        assertEquals(0, left(Pool.FOCUS, moved))
        assertRetryAndStale(wind, moved)
        order("END_TURN")
        npc("END_TURN")

        assertFalse(legal().any { it is String && (it.startsWith("FLURRY_") || it.endsWith("_FOCUS")) })
        assertRejected(mapOf("order" to "FLURRY_DEX_FIXED"))
        assertRejected(mapOf("order" to "STEP_OF_WIND_FOCUS"))
        assertEquals(0, left(Pool.FOCUS, order("STEP_OF_WIND")))
        assertEquals(0, left(Pool.FOCUS, run()))
        assertTrue(faces.isEmpty())
    }
}
