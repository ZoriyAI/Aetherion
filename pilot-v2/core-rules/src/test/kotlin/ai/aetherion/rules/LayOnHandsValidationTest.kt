package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LayOnHandsValidationTest {
    private val f = LayOnHandsFixture

    @Test
    fun touchNeedsTheActorsOwnBonusActionAndKnownDirectPathWithinFiveFeet() {
        val state = f.state()
        assertTrue(f.feature.canTouch(state, f.hero, f.hero, true))
        assertTrue(f.feature.canTouch(state, f.hero, f.target, true))
        assertFalse(f.feature.canTouch(state, f.hero, f.other, true))
        assertFalse(f.feature.canTouch(state.copy(lines = emptyMap()), f.hero, f.target, true))
        val blocked = state.copy(lines = mapOf((f.hero to f.target) to SightLine(Cover.TOTAL, false)))
        assertFalse(f.feature.canTouch(blocked, f.hero, f.target, true))
        val dark = state.copy(lines = mapOf((f.hero to f.target) to SightLine(Cover.HALF, true)))
        assertTrue(f.feature.canTouch(dark, f.hero, f.target, true))
        assertFalse(f.feature.canTouch(state, f.target, f.hero, true))
        val spent = state.fighters.getValue(f.hero).copy(resources = mapOf(f.bonus to Counter(0, 1)))
        assertFalse(f.feature.canTouch(state.replace(spent), f.hero, f.target, true))
    }

    @Test
    fun outsideCombatIgnoresStalePositionsLinesAndBonusWithoutSpendingNextTurnsBonus() {
        val state = f.state()
        val source = state.fighters.getValue(f.hero).copy(resources = mapOf(f.bonus to Counter(0, 1)))
        val target = state.fighters.getValue(f.target).copy(point = Point3(500.0, 0.0, 0.0))
        val scene = state.replace(source).replace(target).copy(lines = emptyMap(), timedMasteries = TimedMasteries())
        assertTrue(f.feature.canTouch(scene, f.hero, f.target, false))
        val healed = f.heal(scene, 2, inCombat = false)
        assertEquals(Counter(0, 1), healed.fighters.getValue(f.hero).resources.getValue(f.bonus))
        assertEquals(Counter(8, 10), f.feature.uses(healed.fighters.getValue(f.hero)))
    }

    @Test
    fun deadTargetsAbsentActorsEmptyStockAndIncapacitatedSourcesAreRejected() {
        val state = f.state()
        val target = state.fighters.getValue(f.target)
        val dead = target.update(hp = 0, track = DeathTrack(dead = true))
        assertFalse(f.feature.canTouch(state.replace(dead), f.hero, f.target, false))
        assertFalse(f.feature.canTouch(state, f.hero, ActorId("absent"), false))
        assertFalse(f.feature.canTouch(state, ActorId("absent"), f.target, false))
        val source = state.fighters.getValue(f.hero)
        val empty = source.copy(resources = source.resources + (f.pool to Counter(0, 10)))
        assertFalse(f.feature.canTouch(state.replace(empty), f.hero, f.target, false))
        for (condition in listOf(Condition.INCAPACITATED, Condition.STUNNED, Condition.UNCONSCIOUS)) {
            val unable = source.copy(conditions = setOf(condition))
            assertFalse(f.feature.canTouch(state.replace(unable), f.hero, f.target, false))
        }
    }

    @Test
    fun pendingReactionOrConcentrationBlocksBothCombatAndSceneUse() {
        val state = f.state()
        val reaction = Reaction(f.touch, state.version, Effect.Heal(1), 1)
        for (waiting in listOf(state.copy(window = reaction), state.copy(awaitingConcentration = f.touch))) {
            for (combat in listOf(true, false)) {
                assertFalse(f.feature.canTouch(waiting, f.hero, f.target, combat))
                assertThrows(IllegalArgumentException::class.java) { f.heal(waiting, 1, inCombat = combat) }
            }
        }
    }

    @Test
    fun zeroNegativeMissingPoisonOverBudgetAndOverflowFailWithoutChangingTheSource() {
        val state = f.state()
        for (points in listOf(Int.MIN_VALUE, -1, 0, 11, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { f.heal(state, points) }
        }
        assertThrows(IllegalArgumentException::class.java) { f.heal(state, 0, cleanse = true) }
        val poisoned = f.poison(state)
        for (points in listOf(6, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { f.heal(poisoned, points, cleanse = true) }
        }
        assertFalse(f.pool in state.fighters.getValue(f.hero).resources)
        assertTrue(Condition.POISONED in poisoned.fighters.getValue(f.target).conditions)
        assertEquals(Counter(1, 1), state.fighters.getValue(f.hero).resources.getValue(f.bonus))
    }
}
