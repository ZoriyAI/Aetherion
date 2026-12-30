package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class MonkStrikesDamageTest {
    private val f = DefensiveActionFixture
    private val monk = MonkStrikes(CharacterLevel(2), true)
    private val native = WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(8)), null)
    private val base = MeleeOption(f.hero, Feet(5), f.clear, 99, native, 99)

    @Test
    fun dexterityAndDieChoicesAreIndependentAndNeverCarryStaleAlternatives() {
        val stale = base.copy(alternative = base, twoHandedStrike = native)
        val choices = listOf(false to false, false to true, true to false, true to true)
        for ((dexterity, die) in choices) {
            val modifier = if (dexterity) 3 else -2
            val selected = monk.strike(stale, modifier, 2, die, dexterity, false)
            assertEquals(modifier + 2, selected.attackBonus)
            assertEquals(modifier, selected.damageBonus)
            assertEquals(DamageType.BLUDGEONING, selected.strike.type)
            assertEquals(if (die) null else 1, selected.strike.fixed)
            assertEquals(if (die) DamageDice(DiceCount(1), DieSides(6)) else null, selected.strike.dice)
            assertEquals(base.reactor, selected.reactor)
            assertEquals(base.sight, selected.sight)
            assertEquals(base.reach, selected.reach)
            assertNull(selected.alternative)
            assertNull(selected.twoHandedStrike)
        }
    }

    @Test
    fun weaponKeepsSelectedNativeGripAndTypeOrExplicitlyUsesMartialArtsDie() {
        val normal = monk.strike(base, 3, 2, false, true, true)
        assertEquals(native, normal.strike)
        assertEquals(3, normal.damageBonus)
        val martial = monk.strike(base, 3, 2, true, true, true)
        assertEquals(WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(6)), null), martial.strike)
        val fixed = base.copy(strike = WeaponStrike(DamageType.SLASHING, null, 4))
        assertEquals(fixed.strike, monk.strike(fixed, -1, 2, false, false, true).strike)
    }

    @Test
    fun martialDieFollowsEveryPublishedMonkTableBoundary() {
        val boundaries = mapOf(1 to 6, 4 to 6, 5 to 8, 10 to 8, 11 to 10, 16 to 10, 17 to 12, 20 to 12)
        for ((level, sides) in boundaries) {
            val rule = MonkStrikes(CharacterLevel(level), true)
            assertEquals(DieSides(sides), rule.strike(base, 2, 2, true, false, false).strike.dice?.sides)
        }
    }

    @Test
    fun ineligibleEquipmentStillAllowsStrengthFixedButRejectsEveryMartialBenefit() {
        val rule = MonkStrikes(CharacterLevel(2), false)
        val strike = rule.strike(base, -2, 2, false, false, false)
        assertEquals(WeaponStrike(DamageType.BLUDGEONING, null, 1), strike.strike)
        assertEquals(-2, strike.damageBonus)
        for ((die, dexterity, weapon) in listOf(Triple(true, false, false), Triple(false, true, false), Triple(false, false, true))) {
            assertThrows(IllegalArgumentException::class.java) { rule.strike(base, 2, 2, die, dexterity, weapon) }
        }
    }

    @Test
    fun canonicalDamagePipelineAddsModifierOnceAndDoublesOnlyMartialDiceOnCritical() {
        val fixed = monk.strike(base, 3, 2, false, false, false)
        val fixedRules = DamageRules(DicePort { error("Fixed unarmed strike must not roll damage dice") })
        val fixedDamage = Effect.DealDamage(fixed.strike, fixed.damageBonus)
        assertEquals(4, fixedRules.apply(f.state().fighters.getValue(f.enemy), fixedDamage, true, false).second.rolled)
        val selected = monk.strike(base, 3, 2, true, false, false)
        val faces = listOf(6, 2).iterator()
        val dieRules = DamageRules(DicePort { faces.next() })
        val selectedDamage = Effect.DealDamage(selected.strike, selected.damageBonus)
        val critical = dieRules.apply(f.state().fighters.getValue(f.enemy), selectedDamage, true, false)
        assertEquals(11, critical.second.rolled)
        val negative = monk.strike(base, -3, 2, false, false, false)
        val negativeDamage = Effect.DealDamage(negative.strike, negative.damageBonus)
        val clamped = fixedRules.apply(f.state().fighters.getValue(f.enemy), negativeDamage, false, false)
        assertEquals(0, clamped.second.rolled)
    }
}
