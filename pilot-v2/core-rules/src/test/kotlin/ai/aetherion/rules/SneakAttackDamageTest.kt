package ai.aetherion.rules

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class SneakAttackDamageTest {
    private val f = SneakAttackFixture

    @Test
    fun criticalDoublesWeaponAndAllSneakDiceButAddsTheFlatBonusOnce() {
        val critical = f.hit(f.state(), 20)
        val sides = mutableListOf<Int>()
        val faces = listOf(3, 4, 1, 2, 3, 4).iterator()
        val dice = DicePort { die ->
            sides.add(die.value)
            faces.next()
        }
        val health = HealthEffects(DamageRules(dice))
        val strike = WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(4)), null)
        val result = health.resolve(critical, f.trigger, Effect.DealDamage(strike, 2, DamageBasis.ATTACK, SneakAttack(3, setOf(f.ally))))
        assertEquals(listOf(4, 4, 6, 6, 6, 6), sides)
        assertFalse(faces.hasNext())
        assertEquals(19, requireNotNull(result.impact).rolled)
        assertEquals(1, result.fighters.getValue(f.target).actor.hp.value)
        assertEquals(setOf(f.rogue), result.sneakAttackUsed)
    }

    @Test
    fun resistanceAndVulnerabilityApplyOnceToTheCombinedWeaponTypeAndOneConcentrationSave() {
        val base = f.state()
        val target = base.fighters.getValue(f.target).update(concentration = listOf(SpellId("concentration")))
        val protected = base.replace(
            target.copy(
                modifiers = mapOf(
                    ModifierId("resistance") to Modifier.Resistance(DamageType.PIERCING),
                    ModifierId("vulnerability") to Modifier.Vulnerability(DamageType.PIERCING),
                ),
            ),
        )
        val hit = f.hit(protected)
        val result = f.engine(2).apply(hit, f.trigger, f.damage())
        val impact = requireNotNull(result.impact)
        assertEquals(3, impact.rolled)
        assertEquals(1, impact.afterResistance)
        assertEquals(2, impact.taken)
        assertEquals(18, result.fighters.getValue(f.target).actor.hp.value)
        assertEquals(10, requireNotNull(impact.concentrationDc).value)
        assertEquals(f.trigger, result.awaitingConcentration)
    }

    @Test
    fun sameTypeReductionAndImmunityAlsoSeeTheWholeDamageEvent() {
        val base = f.state()
        for ((modifier, expected) in listOf(Modifier.Reduction(2) to 1, Modifier.Immune(DamageType.PIERCING) to 0)) {
            val target = base.fighters.getValue(f.target)
            val hit = f.hit(base.replace(target.copy(modifiers = mapOf(ModifierId("protection") to modifier))))
            val result = f.engine(2).apply(hit, f.trigger, f.damage())
            assertEquals(expected, requireNotNull(result.impact).taken)
            assertEquals(setOf(f.rogue), result.sneakAttackUsed)
        }
    }
}
