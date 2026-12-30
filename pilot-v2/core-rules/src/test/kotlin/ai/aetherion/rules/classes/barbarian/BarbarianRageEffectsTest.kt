package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BarbarianRageEffectsTest {
    private val f = DefensiveActionFixture
    private val rage = BarbarianRage(CharacterLevel(1))
    private val attack = f.self.copy(target = f.enemy)
    private fun active() = rage.start(f.state(), f.hero, false)

    @Test
    fun `strength checks and saves have advantage other abilities do not and disadvantage cancels`() {
        val active = active()
        for (ability in CheckAbility.entries) {
            val dice = if (ability == CheckAbility.STR) intArrayOf(2, 19) else intArrayOf(2)
            val check = Effect.AbilityCheck(0, DifficultyClass(15), ability = ability)
            val result = requireNotNull(f.engine(*dice).apply(active, f.self, check).test)
            assertEquals(ability == CheckAbility.STR, result.advantage)
        }
        for (ability in SaveAbility.entries) {
            val dice = if (ability == SaveAbility.STR) intArrayOf(2, 19) else intArrayOf(2)
            val save = Effect.SavingThrow(0, DifficultyClass(15), ability)
            val result = requireNotNull(f.engine(*dice).apply(active, f.attack, save).test)
            assertEquals(ability == SaveAbility.STR, result.advantage)
        }
        val poisoned = f.condition(active, Condition.POISONED, true)
        val check = Effect.AbilityCheck(0, DifficultyClass(15), ability = CheckAbility.STR)
        val canceled = requireNotNull(f.engine(2).apply(poisoned, f.self, check).test)
        assertFalse(canceled.advantage || canceled.disadvantage)
    }

    @Test
    fun `explicit opposed strength checks grant advantage to either raging roller`() {
        val challenger = f.engine(10, 2, 19).apply(
            active(),
            attack,
            Effect.ContestedCheck(0, 0, challengerAbility = CheckAbility.STR),
        )
        assertEquals(19, challenger.test?.natural)
        assertTrue(requireNotNull(challenger.test).advantage)
        val defender = f.engine(2, 19, 10).apply(
            active(),
            f.attack,
            Effect.ContestedCheck(0, 0, defenderAbility = CheckAbility.STR),
        )
        assertEquals(20, defender.test?.targetNumber)
        assertFalse(requireNotNull(defender.test).success)
    }

    @Test
    fun `rage resists all physical damage once even with another resistance and leaves other types alone`() {
        val active = active()
        for (type in DamageType.entries) {
            val unit = active.fighters.getValue(f.hero)
            val mods = if (type == DamageType.SLASHING) mapOf(ModifierId("test:resistance") to Modifier.Resistance(type)) else emptyMap()
            val state = active.replace(unit.copy(modifiers = mods))
            val result = f.engine().apply(state, f.attack, Effect.DealDamage(WeaponStrike(type, null, 9)))
            val expected = if (type in setOf(DamageType.BLUDGEONING, DamageType.PIERCING, DamageType.SLASHING)) 4 else 9
            assertEquals(expected, result.impact?.taken, type.name)
        }
    }

    @Test
    fun `strength weapon or unarmed attack adds two once including critical while dexterity and spells do not`() {
        val strike = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(6)), null)
        for ((ability, weapon, expected) in listOf(
            Triple(CheckAbility.STR, true, 14),
            Triple(CheckAbility.DEX, true, 12),
            Triple(CheckAbility.STR, false, 12),
            Triple(null, true, 12),
        )) {
            val engine = f.engine(20, 4, 5)
            val rolled = engine.apply(active(), attack, Effect.AttackRoll(0, f.clear))
            val result = engine.apply(
                rolled,
                attack,
                Effect.DealDamage(
                    strike,
                    3,
                    DamageBasis.ATTACK,
                    attackAbility = ability,
                    weaponOrUnarmed = weapon,
                ),
            )
            assertEquals(expected, result.impact?.rolled)
        }
        val direct = f.engine().apply(
            active(),
            attack,
            Effect.DealDamage(
                WeaponStrike(DamageType.SLASHING, null, 3),
                attackAbility = CheckAbility.STR,
                weaponOrUnarmed = true,
            ),
        )
        assertEquals(3, direct.impact?.rolled)
    }

    @Test
    fun `completed short and long rests end rage and restore one or all uses`() {
        val unit = active().fighters.getValue(f.hero).let {
            it.copy(resources = it.resources + (Resource(Pool.RAGE) to Counter(0, 2)))
        }
        val die = DieSides(12)
        val profile = LongRestProfile(AbilityScore(14), unit.actor.maxHp, listOf(die), emptyList())
        val short = ShortRest.complete(unit.actor.id, unit.actor.hp, unit.actor.maxHp, AbilityScore(14), emptyList(), 60, emptySet())
            .recoverFeatures(unit, profile)
        assertNull(short.rage)
        assertEquals(Counter(1, 2), rage.uses(short))
        val long = LongRestBenefits.apply(unit, profile, LongRestRecovery(emptySet()))
        assertNull(long.rage)
        assertEquals(Counter(2, 2), rage.uses(long))
    }

    @Test
    fun `zero hp ends rage after resistance is applied`() {
        val active = active()
        val unit = active.fighters.getValue(f.hero).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value - 1)) }
        val result = f.engine().apply(active.replace(unit), f.attack, Effect.DealDamage(WeaponStrike(DamageType.SLASHING, null, 5)))
        assertEquals(0, result.fighters.getValue(f.hero).actor.hp.value)
        assertNull(result.fighters.getValue(f.hero).rage)
        assertTrue(result.fighters.getValue(f.hero).unableToAct)
    }
}

internal class RageDamageParityTest {
    private val f = DefensiveActionFixture
    private val attack = f.self.copy(target = f.enemy)

    @Test
    fun `displayed rage bonus matches applied damage at every supported class level`() {
        for (level in 1..4) {
            val feature = BarbarianRage(CharacterLevel(level))
            val active = feature.start(f.state(), f.hero, false)
            val engine = f.engine(10)
            val rolled = engine.apply(active, attack, Effect.AttackRoll(20, f.clear))
            val result = engine.apply(
                rolled,
                attack,
                Effect.DealDamage(
                    WeaponStrike(DamageType.SLASHING, null, 1),
                    result = DamageBasis.ATTACK,
                    attackAbility = CheckAbility.STR,
                    weaponOrUnarmed = true,
                ),
            )
            assertEquals(2, feature.damageBonus, "SRD bonus at level $level")
            assertEquals(1 + feature.damageBonus, result.impact?.rolled, "Applied bonus at level $level")
        }
    }
}
