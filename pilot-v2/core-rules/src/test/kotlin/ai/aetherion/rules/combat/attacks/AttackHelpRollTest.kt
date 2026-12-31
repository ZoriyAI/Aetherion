package ai.aetherion.rules

import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class AttackHelpRollTest {
    private val f = AttackHelpFixture

    @Test
    fun `a miss still consumes help and the next attack rolls normally`() {
        val missed = f.roll(f.helped(), f.attack, 1, 2)
        assertFalse(requireNotNull(missed.test).success)
        assertTrue(requireNotNull(missed.test).advantage)
        assertTrue(missed.attackHelp.isEmpty())
        assertFalse(requireNotNull(f.roll(missed, f.attack, 12).test).advantage)
    }

    @Test
    fun `help cancels disadvantage and is spent even though there is no advantage`() {
        val state = f.helped()
        val blinded = f.engine().apply(state, f.attack.copy(target = f.ally), Effect.ApplyCondition(Condition.BLINDED))
        val result = f.roll(blinded, f.attack, 12)
        assertFalse(requireNotNull(result.test).advantage)
        assertFalse(requireNotNull(result.test).disadvantage)
        assertTrue(result.attackHelp.isEmpty())
    }

    @Test
    fun `own attack other target and opposing attacker do not consume help`() {
        val own = f.roll(f.helped(), f.trigger, 12)
        val wrongTarget = f.roll(own, f.attack.copy(target = f.helper), 12)
        val opponent = f.roll(wrongTarget, f.attack.copy(source = f.enemy, target = f.helper), 12)
        assertTrue(opponent.hasAttackHelp(f.ally, f.enemy))
        assertFalse(requireNotNull(opponent.test).advantage)
    }

    @Test
    fun `ability check and saving throw do not receive or spend attack help`() {
        val checked = f.engine(12).apply(f.helped(), f.attack, Effect.AbilityCheck(0, DifficultyClass(10)))
        assertFalse(requireNotNull(checked.test).advantage)
        val saved = f.engine(12).apply(checked, f.attack, Effect.SavingThrow(0, DifficultyClass(10)))
        assertFalse(requireNotNull(saved.test).advantage)
        assertTrue(saved.hasAttackHelp(f.ally, f.enemy))
    }

    @Test
    fun `weapon and spell attacks receive the same help and committed sneak attack evidence`() {
        for (physical in listOf(true, false)) {
            val result = f.engine(2, 19).apply(f.helped(), f.attack, Effect.AttackRoll(0, f.clear, weaponOrUnarmed = physical))
            assertEquals(19, result.test?.natural)
            assertTrue(requireNotNull(result.test).advantage)
            if (physical) assertTrue(SneakAttack(1, emptySet()).eligible(result, f.attack))
            assertTrue(result.attackHelp.isEmpty())
        }
    }

    @Test
    fun `help remains after movement and does not require helper adjacency at attack time`() {
        val moved = f.relocate(f.helped(), f.helper, Point3(-30.0, 0.0, 0.0))
        val result = f.roll(moved, f.attack, 2, 19)
        assertTrue(requireNotNull(result.test).advantage)
        assertTrue(result.attackHelp.isEmpty())
    }
}
