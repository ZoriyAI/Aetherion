package ai.aetherion.rules

import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class TimedMasteryTurnTest {
    private val f = TimedMasteryFixture

    @Test
    fun `sap and slow expire at source next start but not target start or round boundary`() {
        val state = f.start(f.state(), f.first).applyTimedMastery(f.first, f.target, WeaponMastery.SAP)
            .applyTimedMastery(f.first, f.target, WeaponMastery.SLOW)
        val targetTurn = f.start(state, f.target)
        assertEquals(2, targetTurn.timedMasteries.effects.size)
        assertEquals(20.0, targetTurn.fighters.getValue(f.target).movementLeft)
        val next = f.start(f.start(targetTurn, f.second), f.first)
        assertTrue(next.timedMasteries.effects.isEmpty())
        assertEquals(30.0, next.masteryAdjustedSpeed(f.target, 30.0))
    }

    @Test
    fun `vex lasts through source next turn and expires when that turn ends`() {
        val state = f.start(f.state(), f.first).applyTimedMastery(f.first, f.target, WeaponMastery.VEX)
        val next = f.start(f.start(state, f.target), f.first)
        assertEquals(1, next.timedMasteries.effects.size)
        assertTrue(requireNotNull(f.attack(next, f.first, f.target, 1, 17).test).advantage)
        assertTrue(f.start(next, f.second).timedMasteries.effects.isEmpty())
    }

    @Test
    fun `off turn vex expires at end of upcoming source turn`() {
        val state = f.start(f.start(f.state(), f.first), f.target)
            .applyTimedMastery(f.first, f.target, WeaponMastery.VEX)
        val next = f.start(state, f.first)
        assertEquals(1, next.timedMasteries.effects.size)
        assertTrue(f.start(next, f.second).timedMasteries.effects.isEmpty())
    }

    @Test
    fun `slow does not stack or recharge reduction and each source expires separately`() {
        val state = f.start(f.state(), f.first).applyTimedMastery(f.first, f.target, WeaponMastery.SLOW)
        val moving = f.engine().apply(state, f.trigger(f.target, f.target), Effect.MoveActor(Point3(15.0, 0.0, 0.0)))
        val repeated = moving.applyTimedMastery(f.first, f.target, WeaponMastery.SLOW)
            .applyTimedMastery(f.second, f.target, WeaponMastery.SLOW)
        assertEquals(15.0, repeated.fighters.getValue(f.target).movementLeft)
        assertEquals(20.0, repeated.masteryAdjustedSpeed(f.target, 30.0))
        val firstExpired = f.start(repeated, f.first)
        assertEquals(20.0, firstExpired.masteryAdjustedSpeed(f.target, 30.0))
        val allExpired = f.start(firstExpired, f.second)
        assertEquals(30.0, allExpired.masteryAdjustedSpeed(f.target, 30.0))
    }

    @Test
    fun `slow floors speed and movement at zero and rejects overspending`() {
        val state = f.state().applyTimedMastery(f.first, f.target, WeaponMastery.SLOW)
        assertEquals(0.0, state.masteryAdjustedSpeed(f.target, 5.0))
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(state, f.trigger(f.target, f.target), Effect.MoveActor(Point3(35.0, 0.0, 0.0)))
        }
    }
}
