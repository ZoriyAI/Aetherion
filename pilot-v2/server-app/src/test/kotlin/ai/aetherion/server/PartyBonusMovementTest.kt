package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBonusMovementTest : CampaignBonusMovementFixture() {
    @Test
    fun paidStepOfWindExposesTurnFlagsOnlyForTheCurrentHeroAndReplaysNoDice() {
        prepareMotion(ClassBasis.MONK, party = true)
        val ally = saved().actors.getValue("p2")
        val initial = movement()
        order("DASH")
        assertRejected(mapOf("order" to "STEP_OF_WIND_FOCUS:p1"))
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "STEP_OF_WIND_FOCUS"))
        val rushed = order("STEP_OF_WIND_FOCUS")
        assertEquals(initial * 3, movement(rushed))
        assertEquals(true, battle(rushed)["disengaged"])
        assertEquals(true, battle(rushed)["jumpDoubled"])
        assertFalse(battle(rushed).containsKey("dodging"))
        assertEquals(1, left(Pool.FOCUS, rushed))
        assertEquals(0, left(Pool.BONUS_ACTION, rushed))
        assertEquals(ally, saved().actors.getValue("p2"))
        assertEquals(rushed, run(command))
        assertEquals(rushed, run())
        val journal = requireNotNull(saved().party)
        assertEquals("STEP_OF_WIND_FOCUS", journal.decisions.last().key)
        assertTrue(journal.decisions.last().rolls.isEmpty())
        assertEquals(false, battle(order("RETREAT:resident:opening"))["reaction"])
        val returned = rotatePartyTurn()
        assertFalse(battle(returned).containsKey("disengaged"))
        assertFalse(battle(returned).containsKey("jumpDoubled"))
        assertEquals(1, left(Pool.FOCUS, returned))
        assertTrue(faces.isEmpty())
        saved()
    }

    private fun rotatePartyTurn(): Map<String, Any?> {
        val handoff = order("END_TURN")
        assertEquals(setOf("phase", "revision", "seat"), handoff.keys)
        val next = reveal("p2")
        assertFalse(battle(next).containsKey("disengaged"))
        assertFalse(battle(next).containsKey("jumpDoubled"))
        assertFalse(legal(next).any { it in bonusMovementOrders })
        order("END_TURN")
        assertFalse(legal().any { it in bonusMovementOrders })
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { npc("STEP_OF_WIND_FOCUS") }
        assertEquals(before, saved())
        npc("END_TURN")
        return reveal("p1")
    }
}
