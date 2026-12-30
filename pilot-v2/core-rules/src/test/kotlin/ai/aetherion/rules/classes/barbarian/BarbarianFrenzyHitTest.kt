package ai.aetherion.rules

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** Exercises ADR-0150 through attack admission and final damage, without inspecting readiness representation. */
internal class BarbarianFrenzyHitTest {
    private val f = FrenzyFixture

    @Test
    fun `first miss retains two d6 for the next strength hit`() {
        for (target in listOf(DefensiveActionFixture.enemy, DefensiveActionFixture.other)) {
            val miss = f.roll(f.state(), reckless = true, faces = intArrayOf(1, 1))
            assertFalse(requireNotNull(miss.test).success)
            val missed = f.damage(miss, faces = intArrayOf())
            assertNull(missed.impact)
            val trigger = f.attack.copy(target = target)
            val hit = f.damage(f.roll(missed, trigger = trigger), trigger = trigger)
            assertEquals(2, hit.impact?.firstHitDice)
            assertEquals(20, hit.impact?.rolled)
        }
    }

    @Test
    fun `second hit gains no rider whether target is repeated or changed`() {
        for (target in listOf(DefensiveActionFixture.enemy, DefensiveActionFixture.other)) {
            val first = f.damage(f.roll(f.state(), reckless = true))
            assertEquals(2, first.impact?.firstHitDice)
            val trigger = f.attack.copy(target = target)
            val second = f.damage(f.roll(first, trigger = trigger), faces = intArrayOf(4), trigger = trigger)
            assertEquals(0, second.impact?.firstHitDice)
            assertEquals(9, second.impact?.rolled)
        }
    }

    @Test
    fun `fixed unarmed strike gains the same two d6 as a weapon`() {
        val result = f.damage(
            f.roll(f.state(), reckless = true),
            faces = intArrayOf(4, 5),
            strike = WeaponStrike(DamageType.BLUDGEONING, null, 1),
        )
        assertEquals(2, result.impact?.firstHitDice)
        assertEquals(15, result.impact?.rolled)
    }

    @Test
    fun `critical doubles weapon and rider dice while flat and rage bonuses apply once`() {
        val critical = f.roll(f.state(), reckless = true, faces = intArrayOf(2, 20))
        val result = f.damage(critical, faces = intArrayOf(1, 2, 3, 4, 5, 6))
        assertEquals(4, result.impact?.firstHitDice)
        assertEquals(26, result.impact?.rolled)
        val second = f.damage(f.roll(result), faces = intArrayOf(4))
        assertEquals(0, second.impact?.firstHitDice)
        assertEquals(9, second.impact?.rolled)
    }
}

/** Supplies only trusted eligibility and inputs; [CombatEngine] owns declaration, dice and damage timing. */
internal object FrenzyFixture {
    val base = DefensiveActionFixture
    val attack = base.self.copy(target = base.enemy)
    val rage = BarbarianRage(CharacterLevel(3))
    private val weapon = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(6)), null)

    fun state(eligible: Boolean = true, raging: Boolean = true): CombatState {
        val initial = base.state()
        val healthy = initial.copy(
            fighters = initial.fighters.mapValues { (_, unit) ->
                unit.copy(actor = ActorStateCodec.restore(unit.actor.id, HitPoints(100), HitPoints(100)))
            },
        )
        val hero = healthy.fighters.getValue(base.hero)
        val projected = healthy.replace(hero.copy(firstHitRider = if (eligible) FirstHitRider.RAGE_DICE else null))
        return if (raging) rage.start(projected, base.hero, false) else projected
    }

    fun roll(
        state: CombatState,
        reckless: Boolean = false,
        ability: CheckAbility? = CheckAbility.STR,
        physical: Boolean = true,
        enabled: Boolean = true,
        faces: IntArray = intArrayOf(2, 19),
        trigger: Trigger = attack,
    ): CombatState = base.engine(*faces).apply(
        state,
        trigger,
        Effect.AttackRoll(
            0,
            base.clear,
            rageEnemy = true,
            attackAbility = ability,
            reckless = reckless,
            weaponOrUnarmed = physical,
            firstHitEnabled = enabled,
        ),
    )

    fun damage(
        state: CombatState,
        faces: IntArray = intArrayOf(4, 5, 6),
        strike: WeaponStrike = weapon,
        ability: CheckAbility? = CheckAbility.STR,
        physical: Boolean = true,
        trigger: Trigger = attack,
        bonus: Int = 3,
    ): CombatState = FrenzyDamageDice.apply(
        state,
        trigger,
        Effect.DealDamage(strike, bonus, DamageBasis.ATTACK, attackAbility = ability, weaponOrUnarmed = physical),
        faces,
    )
}
