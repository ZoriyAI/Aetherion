package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SpellId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LayOnHandsTest {
    private val f = LayOnHandsFixture

    @Test
    fun historicalStockAndLevelGrowthPreserveSpentPointsWithoutMaterialisingReads() {
        val actor = f.state().fighters.getValue(f.hero)
        val first = LayOnHands(CharacterLevel(1))
        assertEquals(Counter(5, 5), first.uses(actor))
        val spent = actor.copy(resources = actor.resources + (f.pool to Counter(2, 5)))
        assertEquals(Counter(7, 10), f.feature.uses(spent))
        assertEquals(Counter(2, 5), spent.resources.getValue(f.pool))
        assertFalse(f.pool in actor.resources)
        assertEquals(100, LayOnHands(CharacterLevel(20)).maximum)
    }

    @Test
    fun healingSpendsDeclaredPointsEvenWhenMostHealingIsLostAndDoesNotRollOrCast() {
        val before = f.state()
        val target = before.fighters.getValue(f.target).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value - 19)) }
        val source = before.fighters.getValue(f.hero).changeConcentration(listOf(SpellId("focus")))
        val state = before.replace(target).replace(source)
        val result = f.heal(state, 8)
        assertEquals(20, result.fighters.getValue(f.target).actor.hp.value)
        val paid = result.fighters.getValue(f.hero)
        assertEquals(Counter(2, 10), paid.resources.getValue(f.pool))
        assertEquals(Counter(0, 1), paid.resources.getValue(f.bonus))
        assertEquals(source.actor.activeConcentrations, paid.actor.activeConcentrations)
        assertEquals(source.actor.slots, paid.actor.slots)
        assertEquals(state.slotCasters, result.slotCasters)
    }

    @Test
    fun healingAtZeroResetsDeathTrackButPreservesProneAndIndependentConditions() {
        val state = f.state()
        val fallen = state.fighters.getValue(f.target)
            .let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            .copy(death = DeathTrack(1, 2))
        val result = f.heal(state.replace(fallen), 3).fighters.getValue(f.target)
        assertEquals(3, result.actor.hp.value)
        assertEquals(DeathTrack(), result.death)
        assertFalse(Condition.UNCONSCIOUS in result.conditions)
        assertTrue(Condition.PRONE in result.conditions)
        val curse = ConditionInstance(Condition.UNCONSCIOUS, f.other, 7)
        val both = fallen.copy(conditionInstances = setOf(curse), conditions = fallen.conditions + Condition.BLINDED)
        val stillAsleep = f.heal(state.replace(both), 3).fighters.getValue(f.target)
        assertTrue(Condition.UNCONSCIOUS in stillAsleep.conditions)
        assertTrue(Condition.BLINDED in stillAsleep.conditions)
        assertEquals(setOf(curse), stillAsleep.recordedConditionInstances())
        assertFalse(stillAsleep.isUnconsciousFromHp())
    }

    @Test
    fun cleanseCostsFiveAndRemovesEveryPoisonCauseWithoutHealingAtZero() {
        val state = f.state()
        val fallen = state.fighters.getValue(f.target)
            .let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            .copy(death = DeathTrack(1, 1))
        val poisoned = f.poison(f.poison(state.replace(fallen)), f.other)
        val cleansed = f.heal(poisoned, 0, cleanse = true)
        val target = cleansed.fighters.getValue(f.target)
        assertEquals(fallen.actor.hp, target.actor.hp)
        assertEquals(fallen.death, target.death)
        assertTrue(Condition.UNCONSCIOUS in target.conditions)
        assertTrue(Condition.PRONE in target.conditions)
        assertFalse(Condition.POISONED in target.conditions)
        assertTrue(target.instancesOf(Condition.POISONED).isEmpty())
        assertEquals(Counter(5, 10), f.feature.uses(cleansed.fighters.getValue(f.hero)))
    }

    @Test
    fun combinedPaymentIsAtomicAndHealingAloneKeepsPoison() {
        val state = f.poison(f.state())
        val damaged = state.replace(state.fighters.getValue(f.target).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value - 10)) })
        val result = f.heal(damaged, 5, cleanse = true)
        assertEquals(15, result.fighters.getValue(f.target).actor.hp.value)
        assertFalse(Condition.POISONED in result.fighters.getValue(f.target).conditions)
        assertEquals(Counter(0, 10), f.feature.uses(result.fighters.getValue(f.hero)))
        assertTrue(Condition.POISONED in f.heal(damaged, 1).fighters.getValue(f.target).conditions)
        assertEquals(HitPoints(10), damaged.fighters.getValue(f.target).actor.hp)
    }
}
