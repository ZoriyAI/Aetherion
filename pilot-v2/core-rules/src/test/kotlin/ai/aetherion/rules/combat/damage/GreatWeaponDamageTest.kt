package ai.aetherion.rules

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class GreatWeaponDamageTest {
    private val f = TimedMasteryFixture
    private val target = f.state().fighters.getValue(f.target)
    private val style = DamageDiceRule.GREAT_WEAPON_FIGHTING
    private val strike = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(6)), null)

    @Test
    fun transformationPreservesEveryRawFaceAndFlatModifierWhileCriticalDoublesDice() {
        val faces = listOf(1, 2, 3, 4).iterator()
        val recorded = mutableListOf<Int>()
        val rules = DamageRules(DicePort { faces.next().also { recorded.add(it) } })
        val weapon = strike.copy(dice = DamageDice(DiceCount(2), DieSides(6)))
        val damage = Effect.DealDamage(weapon, -2, DamageBasis.ATTACK, damageDiceRule = style)
        val result = rules.apply(target, damage, true, false)
        assertEquals(11, result.second.rolled)
        assertEquals(listOf(1, 2, 3, 4), recorded)
        assertEquals(false, faces.hasNext())
    }

    @Test
    fun invalidOriginalFacesAreRejectedBeforeApplyingTheMinimum() {
        val damage = Effect.DealDamage(strike, result = DamageBasis.ATTACK, damageDiceRule = style)
        for (face in listOf(0, 7)) {
            val rules = DamageRules(DicePort { face })
            assertThrows(IllegalArgumentException::class.java) { rules.apply(target, damage, false, false) }
        }
    }

    @Test
    fun styleCannotAttachToDirectOrSavingThrowDamage() {
        for (basis in listOf(DamageBasis.DIRECT, DamageBasis.SAVE_FOR_HALF)) {
            assertThrows(IllegalArgumentException::class.java) {
                Effect.DealDamage(strike, result = basis, damageDiceRule = style)
            }
        }
    }

    @Test
    fun damageDefaultsToOriginalValuesIncludingFixedDamage() {
        val rules = DamageRules(DicePort { 1 })
        val ordinary = Effect.DealDamage(strike, 2, DamageBasis.ATTACK)
        assertEquals(3, rules.apply(target, ordinary, false, false).second.rolled)
        val fixed = Effect.DealDamage(WeaponStrike(DamageType.BLUDGEONING, null, 1), 2)
        assertEquals(3, rules.apply(target, fixed, true, false).second.rolled)
    }

    @Test
    fun additionalAttackDamageDiceUseTheSameRuleAndCriticalMultiplier() {
        val sides = mutableListOf<Int>()
        val rules = DamageRules(
            DicePort { die ->
                sides.add(die.value)
                2
            },
        )
        val damage = Effect.DealDamage(strike, 1, DamageBasis.ATTACK, damageDiceRule = style)
        assertEquals(13, rules.apply(target, damage, true, false, sneakDice = 1).second.rolled)
        assertEquals(listOf(6, 6, 6, 6), sides)
    }

    @Test
    fun stylePrecedesResistanceRoundingAndVulnerability() {
        val defended = target.copy(
            modifiers = mapOf(
                ModifierId("resistance") to Modifier.Resistance(DamageType.SLASHING),
                ModifierId("vulnerability") to Modifier.Vulnerability(DamageType.SLASHING),
            ),
        )
        val rules = DamageRules(DicePort { 1 })
        val damage = Effect.DealDamage(strike, result = DamageBasis.ATTACK, damageDiceRule = style)
        val result = rules.apply(defended, damage, false, false).second
        assertEquals(3, result.rolled)
        assertEquals(1, result.afterResistance)
        assertEquals(2, result.taken)
    }
}
