package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/** SRD 5.2.1 pp28–29,47–48,50–51,53–54,61–62: actual level-five payments and dice. */
internal class FifthClassResourceTest {
    @Test
    fun fifthLevelRageSpendsOneOfThreeWithoutChangingItsTwoPointDamageBonus() {
        val f = DefensiveActionFixture
        val rule = BarbarianRage(CharacterLevel(5))
        val before = f.state()
        val after = rule.start(before, f.hero, false)
        assertEquals(3, rule.maximum)
        assertEquals(2, rule.damageBonus)
        assertEquals(Counter(2, 3), rule.uses(after.fighters.getValue(f.hero)))
        assertEquals(Counter(0, 1), after.fighters.getValue(f.hero).resources[Resource(Pool.BONUS_ACTION)])
        assertFalse(Resource(Pool.RAGE) in before.fighters.getValue(f.hero).resources)
    }

    @Test
    fun fifthLevelPaladinCanSpendTwentyFivePointsWithoutRollingOrCasting() {
        val f = LayOnHandsFixture
        val before = f.state()
        val after = LayOnHands(CharacterLevel(5)).apply(fEngine(), before, f.touch, 25, false, true)
        val paid = after.fighters.getValue(f.hero)
        assertEquals(Counter(0, 25), paid.resources[f.pool])
        assertEquals(Counter(0, 1), paid.resources[f.bonus])
        assertEquals(before.fighters.getValue(f.hero).actor.slots, paid.actor.slots)
    }

    @Test
    fun fifthLevelMonkPaysFromFiveFocusAndUsesD8OnMartialArtsStrike() {
        val f = DefensiveActionFixture
        val feature = MonkStrikes(CharacterLevel(5), true)
        val before = f.state()
        val after = feature.pay(before, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        assertEquals(Counter(4, 5), after.fighters.getValue(f.hero).resources[Resource(Pool.FOCUS)])
        assertEquals(Counter(0, 1), after.fighters.getValue(f.hero).resources[Resource(Pool.BONUS_ACTION)])
        val base = MeleeOption(f.hero, Feet(5), f.clear, 0, WeaponStrike(DamageType.BLUDGEONING, null, 1), 0)
        val strike = feature.strike(base, 3, 3, true, true, false)
        assertEquals(DieSides(8), requireNotNull(strike.strike.dice).sides)
        assertEquals(6, strike.attackBonus)
    }

    @Test
    fun fifthLevelFighterHealingAddsFiveAndSpendsOneOfThreeUses() {
        val f = DefensiveActionFixture
        val state = f.state()
        val wounded = state.fighters.getValue(f.hero).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value - 1)) }
        val before = state.replace(wounded)
        val result = SecondWind(CharacterLevel(5)).heal(f.engine(4), before, f.self, true)
        assertEquals(4, result.face)
        assertEquals(9, result.healed)
        assertEquals(Counter(2, 3), result.state.fighters.getValue(f.hero).resources[Resource(Pool.SECOND_WIND)])
    }

    @Test
    fun fifthLevelRogueAddsExactlyThreeD6AndCannotRepeatOnTheSameTurn() {
        val f = SneakAttackFixture
        val hit = f.hit()
        val feature = SneakAttack(5, setOf(f.ally))
        val sides = mutableListOf<DieSides>()
        val health = HealthEffects(
            DamageRules(
                DicePort {
                    sides.add(it)
                    2
                },
            ),
        )
        val result = health.resolve(hit, f.trigger, f.damage(feature))
        assertEquals(listOf(DieSides(6), DieSides(6), DieSides(6)), sides)
        assertEquals(7, requireNotNull(result.impact).rolled)
        assertEquals(setOf(f.rogue), result.sneakAttackUsed)
        assertFalse(feature.eligible(result, f.trigger))
    }

    private fun fEngine() = DefensiveActionFixture.engine()
}
