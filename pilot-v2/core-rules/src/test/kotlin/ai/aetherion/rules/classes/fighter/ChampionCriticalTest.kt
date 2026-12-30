package ai.aetherion.rules

import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ChampionCriticalTest {
    private val f = TimedMasteryFixture
    private val trigger = f.trigger(f.first, f.second)
    private val strike = Effect.AttackRoll(0, f.clear, weaponOrUnarmed = true)

    private fun state(champion: Boolean = true, ac: Int = 10): CombatState {
        val initial = f.state()
        return initial.replace(initial.fighters.getValue(f.first).copy(champion = champion))
            .replace(initial.fighters.getValue(f.second).copy(ac = ArmorClass(ac)))
    }

    @Test
    fun `nineteen and twenty critically hit with weapons or unarmed strikes regardless of armor`() {
        for (face in listOf(19, 20)) {
            val result = f.engine(face).apply(state(ac = 30), trigger, strike)
            assertTrue(requireNotNull(result.test).success)
            assertTrue(requireNotNull(result.test).critical)
            assertTrue(result.attackHits(requireNotNull(result.test)))
        }
    }

    @Test
    fun `eighteen hits normally and natural one still misses`() {
        val ordinary = requireNotNull(f.engine(18).apply(state(), trigger, strike).test)
        assertTrue(ordinary.success)
        assertFalse(ordinary.critical)
        val missed = requireNotNull(f.engine(1).apply(state(), trigger, strike.copy(bonus = 100)).test)
        assertFalse(missed.success || missed.critical)
    }

    @Test
    fun `nineteen is not critical for a spell or an actor without champion`() {
        val spell = requireNotNull(f.engine(19).apply(state(), trigger, strike.copy(weaponOrUnarmed = false)).test)
        val ordinary = requireNotNull(f.engine(19).apply(state(champion = false), trigger, strike).test)
        assertFalse(spell.critical || ordinary.critical)
        assertTrue(requireNotNull(f.engine(20).apply(state(), trigger, strike.copy(weaponOrUnarmed = false)).test).critical)
    }

    @Test
    fun `critical uses the selected d20 and doubles damage dice`() {
        val initial = state()
        val unit = initial.fighters.getValue(f.first)
        val disadvantaged = initial.replace(unit.copy(modifiers = mapOf(ModifierId("test:disadvantage") to Modifier.Disadvantage)))
        assertFalse(requireNotNull(f.engine(19, 18).apply(disadvantaged, trigger, strike).test).critical)
        val engine = f.engine(19, 3, 4)
        val attacked = engine.apply(initial, trigger, strike)
        val weapon = WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(6)), null)
        val after = engine.apply(attacked, trigger, Effect.DealDamage(weapon, 2, DamageBasis.ATTACK))
        assertEquals(11, after.fighters.getValue(f.second).actor.hp.value)
    }

    @Test
    fun `automatic critical hit on helpless target does not bypass later armor increases`() {
        val initial = state(champion = false)
        val helpless = initial.replace(initial.fighters.getValue(f.second).copy(conditions = setOf(Condition.PARALYZED)))
        val attacked = f.engine(19, 19).apply(helpless, trigger, strike)
        assertTrue(requireNotNull(attacked.test).critical)
        val defended = attacked.replace(attacked.fighters.getValue(f.second).copy(ac = ArmorClass(30)))
        assertFalse(defended.attackHits(requireNotNull(attacked.test)))
    }
}
