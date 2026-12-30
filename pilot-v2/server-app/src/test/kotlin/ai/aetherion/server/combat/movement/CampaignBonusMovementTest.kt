package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Actual campaign commands and retained SQLite/journal replay. */
internal class CampaignBonusMovementTest : CampaignBonusMovementFixture() {
    @Test
    fun rogueDashAfterActionDashSpendsOnlyBonusAndStillProvokes() {
        prepareMotion(ClassBasis.ROGUE)
        val initial = movement()
        order("DASH")
        assertEquals(0, left(Pool.ACTION))
        assertTrue("CUNNING_DASH" in legal())
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "CUNNING_DASH"))
        val rushed = order("CUNNING_DASH")
        assertEquals(initial * 3, movement(rushed))
        assertEquals(0, left(Pool.ACTION, rushed))
        assertEquals(0, left(Pool.BONUS_ACTION, rushed))
        assertEquals(1, left(Pool.REACTION, rushed))
        assertFalse(battle(rushed).containsKey("disengaged"))
        assertFalse(battle(rushed).containsKey("jumpDoubled"))
        assertEquals(rushed, run(command))
        assertEquals(rushed, run())
        assertRejected(mapOf("order" to "CUNNING_DISENGAGE"))
        val paused = order("RETREAT")
        assertEquals(true, battle(paused)["reaction"])
        assertFalse(battle(paused).containsKey("jumpDoubled"))
        assertRejected(mapOf("order" to "CUNNING_DASH"))
        npc("DECLINE")
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun rogueBonusDisengageAfterDodgePreventsOpportunityAndExpiresOnOwnTurn() {
        prepareMotion(ClassBasis.ROGUE)
        order("DODGE")
        val escaped = order("CUNNING_DISENGAGE")
        assertEquals(true, battle(escaped)["disengaged"])
        assertFalse(battle(escaped).containsKey("jumpDoubled"))
        val moved = order("RETREAT")
        assertEquals(false, battle(moved)["reaction"])
        assertEquals(10, battle(moved)["distance"])
        assertEquals(moved, run())
        order("END_TURN")
        assertFalse(battle().containsKey("disengaged"))
        npc("END_TURN")
        assertFalse(battle().containsKey("disengaged"))
        assertFalse(battle().containsKey("dodging"))
        assertTrue("CUNNING_DISENGAGE" in legal())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun firstLevelDoesNotGrantClassBonusMovement() {
        prepareMotion(ClassBasis.ROGUE, veteran = false)
        assertFalse(legal().any { it in bonusMovementOrders })
        assertRejected(mapOf("order" to "CUNNING_DASH"))
        assertRejected(mapOf("order" to "PATIENT_DEFENSE"))
        assertRejected(mapOf("order" to "STEP_OF_WIND"))
        assertTrue(faces.isEmpty())
    }
}
