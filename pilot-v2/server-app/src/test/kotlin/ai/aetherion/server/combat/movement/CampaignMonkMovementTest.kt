package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMonkMovementTest : CampaignBonusMovementFixture() {
    @Test
    fun paidPatientDefenseCombinesDisengageDodgeAndOneFocusAfterActionSpent() {
        prepareMotion(ClassBasis.MONK)
        order("DASH")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "PATIENT_DEFENSE_FOCUS"))
        val defended = order("PATIENT_DEFENSE_FOCUS")
        assertEquals(true, battle(defended)["disengaged"])
        assertEquals(listOf("p1"), battle(defended)["dodging"])
        assertFalse(battle(defended).containsKey("jumpDoubled"))
        assertEquals(1, left(Pool.FOCUS, defended))
        assertEquals(0, left(Pool.ACTION, defended))
        assertEquals(0, left(Pool.BONUS_ACTION, defended))
        assertEquals(defended, run(command))
        assertEquals(defended, run())
        assertEquals(false, battle(order("RETREAT"))["reaction"])
        order("END_TURN")
        npc("END_TURN")
        order("PATIENT_DEFENSE_FOCUS")
        assertEquals(0, left(Pool.FOCUS))
        order("END_TURN")
        npc("END_TURN")
        assertTrue("PATIENT_DEFENSE" in legal() && "STEP_OF_WIND" in legal())
        assertFalse("PATIENT_DEFENSE_FOCUS" in legal() || "STEP_OF_WIND_FOCUS" in legal())
        assertRejected(mapOf("order" to "STEP_OF_WIND_FOCUS"))
        val free = order("PATIENT_DEFENSE")
        assertEquals(true, battle(free)["disengaged"])
        assertFalse(battle(free).containsKey("dodging"))
        assertEquals(0, left(Pool.FOCUS, free))
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun freeStepOfWindSpendsBonusWithoutFocusDisengageOrJumpDoubling() {
        prepareMotion(ClassBasis.MONK)
        val initial = movement()
        val rushed = order("STEP_OF_WIND")
        assertEquals(initial * 2, movement(rushed))
        assertEquals(2, left(Pool.FOCUS, rushed))
        assertEquals(1, left(Pool.ACTION, rushed))
        assertEquals(0, left(Pool.BONUS_ACTION, rushed))
        assertFalse(battle(rushed).containsKey("disengaged"))
        assertFalse(battle(rushed).containsKey("jumpDoubled"))
        assertEquals(true, battle(order("RETREAT"))["reaction"])
        npc("DECLINE")
        assertTrue(faces.isEmpty())
    }
}
