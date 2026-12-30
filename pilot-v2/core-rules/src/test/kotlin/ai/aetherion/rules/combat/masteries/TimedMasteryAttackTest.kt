package ai.aetherion.rules

import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class TimedMasteryAttackTest {
    private val f = TimedMasteryFixture

    @Test
    fun `ordinary attack receives no mastery or extra die`() {
        val state = f.attack(f.state(), f.first, f.target, 12)
        assertEquals(12, state.test?.natural)
        assertFalse(requireNotNull(state.test).advantage)
        assertTrue(state.timedMasteries.effects.isEmpty())
    }

    @Test
    fun `sap from several sources is consumed on next attack even on miss`() {
        val state = f.state().applyTimedMastery(f.first, f.target, WeaponMastery.SAP)
            .applyTimedMastery(f.second, f.target, WeaponMastery.SAP)
        val rolled = f.attack(state, f.target, f.first, 19, 1)
        assertEquals(1, rolled.test?.natural)
        assertFalse(requireNotNull(rolled.test).success)
        assertTrue(rolled.timedMasteries.effects.isEmpty())
        assertEquals(15, f.attack(rolled, f.target, f.first, 15).test?.natural)
    }

    @Test
    fun `vex is source and target specific and consumed even when it misses`() {
        val state = f.state().applyTimedMastery(f.first, f.target, WeaponMastery.VEX)
        val otherSource = f.attack(state, f.second, f.target, 11)
        val otherTarget = f.attack(otherSource, f.first, f.second, 11)
        assertEquals(state.timedMasteries, otherTarget.timedMasteries)
        val rolled = f.attack(otherTarget, f.first, f.target, 1, 2)
        assertEquals(2, rolled.test?.natural)
        assertTrue(requireNotNull(rolled.test).advantage)
        assertFalse(requireNotNull(rolled.test).success)
        assertTrue(rolled.timedMasteries.effects.isEmpty())
    }

    @Test
    fun `sap and vex cancel but both are consumed on the normal roll`() {
        val state = f.state().applyTimedMastery(f.second, f.first, WeaponMastery.SAP)
            .applyTimedMastery(f.first, f.target, WeaponMastery.VEX)
        val rolled = f.attack(state, f.first, f.target, 13)
        assertEquals(13, rolled.test?.natural)
        assertFalse(requireNotNull(rolled.test).advantage)
        assertTrue(rolled.timedMasteries.effects.isEmpty())
    }

    @Test
    fun `vex from another source survives the matching source attack`() {
        val state = f.state().applyTimedMastery(f.first, f.target, WeaponMastery.VEX)
            .applyTimedMastery(f.second, f.target, WeaponMastery.VEX)
        val rolled = f.attack(state, f.first, f.target, 2, 14)
        assertEquals(f.second, rolled.timedMasteries.effects.single().source)
        assertTrue(requireNotNull(f.attack(rolled, f.second, f.target, 3, 15).test).advantage)
    }

    @Test
    fun `ability check does not consume timed attack effects`() {
        val state = f.state().applyTimedMastery(f.second, f.first, WeaponMastery.SAP)
        val checked = CombatChecks(CombatRolls(DicePort { 12 })).resolve(
            state,
            f.trigger(f.first, f.target),
            Effect.AbilityCheck(0, ai.aetherion.domain.DifficultyClass(10)),
        )
        assertEquals(state.timedMasteries, checked.timedMasteries)
    }
}
