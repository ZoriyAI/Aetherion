package ai.aetherion.rules

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises condition ownership independently of the zero-HP cause, including trusted snapshot restoration. */
internal class ConditionOverlapTest {
    private val f = LayOnHandsFixture
    private val first = ConditionInstance(Condition.UNCONSCIOUS, f.hero, 1)
    private val second = ConditionInstance(Condition.UNCONSCIOUS, f.other, 2)

    @Test
    fun applyingIndependentSourcesAtZeroKeepsBothAndTheVitalityCause() {
        for (restored in listOf(false, true)) {
            val fallen = living().let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            val one = snapshot(fallen, restored).applyInstance(first)
            assertSources(one, setOf(first), zeroHp = true)
            val both = snapshot(one, restored).applyInstance(second)
            assertSources(both, setOf(first, second), zeroHp = true)
            val last = snapshot(both, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, first))
            assertSources(last, setOf(second), zeroHp = true)
            val onlyVitality = snapshot(last, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, second))
            assertSources(onlyVitality, emptySet(), zeroHp = true)
            val healed = snapshot(onlyVitality, restored).changeHealth(HealthChange.Heal(1))
            assertSources(healed, emptySet(), zeroHp = false)
            assertTrue(Condition.PRONE in healed.conditions)
        }
    }

    @Test
    fun restoredOverlappingCausesKeepTheEarlierSourceWhenAnotherIsApplied() {
        val fallen = living().let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
        val restored = snapshot(fallen.copy(conditionInstances = setOf(first)), true)
        val both = restored.applyInstance(second)
        assertSources(both, setOf(first, second), zeroHp = true)
        val last = both.endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, second))
        assertSources(last, setOf(first), zeroHp = true)
        val healed = snapshot(last, true).changeHealth(HealthChange.Heal(1))
        assertSources(healed, setOf(first), zeroHp = false)
        val awake = healed.endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, first))
        assertSources(awake, emptySet(), zeroHp = false)
    }

    @Test
    fun fallingWithIndependentSourcesAndHealingRetainTheRemainingSource() {
        for (restored in listOf(false, true)) {
            val asleep = living().applyInstance(first).applyInstance(second)
            assertSources(asleep, setOf(first, second), zeroHp = false)
            val fallen = snapshot(asleep, restored).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            assertSources(fallen, setOf(first, second), zeroHp = true)
            val last = snapshot(fallen, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, first))
            assertSources(last, setOf(second), zeroHp = true)
            val healed = snapshot(last, restored).changeHealth(HealthChange.Heal(1))
            assertSources(healed, setOf(second), zeroHp = false)
            val awake = snapshot(healed, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, second))
            assertSources(awake, emptySet(), zeroHp = false)
            assertTrue(Condition.PRONE in awake.conditions)
        }
    }

    @Test
    fun endingTheLastIndependentSourceAtZeroDoesNotWakeTheTarget() {
        for (restored in listOf(false, true)) {
            val asleep = living().applyInstance(first).applyInstance(second)
            val fallen = snapshot(asleep, restored).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            val last = snapshot(fallen, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, first))
            val onlyVitality = snapshot(last, restored).endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, second))
            assertSources(onlyVitality, emptySet(), zeroHp = true)
            assertEquals(0, onlyVitality.actor.hp.value)
            assertTrue(onlyVitality.unableToAct)
            val healed = snapshot(onlyVitality, restored).changeHealth(HealthChange.Heal(1))
            assertSources(healed, emptySet(), zeroHp = false)
            assertFalse(healed.unableToAct)
        }
    }

    private fun living(): Combatant = f.state().fighters.getValue(f.target)

    @Test
    fun anUnrecordedStartingCauseSurvivesFallingAndHealing() {
        val starting = ConditionInstance(Condition.UNCONSCIOUS, null, 0)
        for (restored in listOf(false, true)) {
            val asleep = living().copy(conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE))
            val fallen = snapshot(asleep, restored).let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) }
            assertSources(fallen, setOf(starting), zeroHp = true)
            val healed = snapshot(fallen, restored).changeHealth(HealthChange.Heal(1))
            assertSources(healed, setOf(starting), zeroHp = false)
            val awake = healed.endInstance(Effect.RemoveCondition(Condition.UNCONSCIOUS, starting))
            assertSources(awake, emptySet(), zeroHp = false)
        }
    }

    /** Reconstructs only trusted combat facts, retaining the separately persisted zero-HP marker. */
    private fun snapshot(unit: Combatant, restore: Boolean): Combatant = if (!restore) {
        unit
    } else {
        Combatant(
            actor = unit.actor,
            ac = unit.ac,
            point = unit.point,
            movementLeft = unit.movementLeft,
            death = unit.death,
            conditions = unit.conditions.toSet(),
            conditionInstances = unit.recordedConditionInstances(),
            unconsciousFromHp = unit.isUnconsciousFromHp(),
        )
    }

    private fun assertSources(unit: Combatant, expected: Set<ConditionInstance>, zeroHp: Boolean) {
        assertEquals(expected, unit.recordedConditionInstances())
        assertEquals(expected, unit.instancesOf(Condition.UNCONSCIOUS))
        assertEquals(zeroHp, unit.isUnconsciousFromHp())
        assertEquals(zeroHp || expected.isNotEmpty(), Condition.UNCONSCIOUS in unit.conditions)
    }
}
