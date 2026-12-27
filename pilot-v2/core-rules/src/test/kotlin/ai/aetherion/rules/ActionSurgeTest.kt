package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ActionSurgeTest {
    private val f = DefensiveActionFixture
    private val feature = ActionSurge(CharacterLevel(2))
    private val pool = Resource(Pool.ACTION_SURGE)

    @Test
    fun fighterLevelControlsGrantAndStockWithoutMaterialisingHistoricalMissingCounters() {
        val state = f.state()
        for ((level, maximum) in listOf(1 to 0, 2 to 1, 16 to 1, 17 to 2, 20 to 2)) {
            val rule = ActionSurge(CharacterLevel(level))
            assertEquals(maximum, rule.maximum)
            assertEquals(Counter(maximum, maximum), rule.uses(state.fighters.getValue(f.hero)))
            assertEquals(level >= 2, rule.canUse(state, f.hero))
        }
        assertFalse(pool in state.fighters.getValue(f.hero).resources)
        assertThrows(IllegalArgumentException::class.java) { ActionSurge(CharacterLevel(1)).use(state, f.hero) }
    }

    @Test
    fun activationSpendsExactlyOneFeatureUseAndChangesNoOtherCombatantFact() {
        val state = f.state()
        val before = state.fighters.getValue(f.hero)
        val result = feature.use(state, f.hero)
        assertEquals(before.copy(resources = before.resources + (pool to Counter(0, 1))), result.fighters.getValue(f.hero))
        assertEquals(state.copy(fighters = result.fighters, surgeTurn = SurgeTurn(f.hero, true, true), version = state.version + 1), result)
        assertTrue(result.hasSurgeAction(f.hero))
        assertTrue(result.canTakeNonMagicAction(f.hero))
        assertFalse(result.hasSurgeAction(f.enemy))
        assertFalse(feature.canUse(result, f.hero))
    }

    @Test
    fun seventeenthLevelStillCannotReactivateAfterSpendingTheExtraActionOnTheSameTurn() {
        val rule = ActionSurge(CharacterLevel(17))
        val initial = f.state()
        val activated = rule.use(initial, f.hero)
        assertEquals(Counter(1, 2), rule.uses(activated.fighters.getValue(f.hero)))
        val spent = f.engine().spendNonMagicAction(activated, f.self)
        assertFalse(spent.hasSurgeAction(f.hero))
        assertFalse(rule.canUse(spent, f.hero))
        assertThrows(IllegalArgumentException::class.java) { rule.use(spent, f.hero) }
        val next = f.start(f.start(spent, f.enemy), f.hero)
        val second = rule.use(next, f.hero)
        assertEquals(Counter(0, 2), rule.uses(second.fighters.getValue(f.hero)))
        assertFalse(rule.canUse(f.start(second, f.hero), f.hero))
    }

    @Test
    fun wrongActorMissingOwnerEmptyStockAndUnvalidatedStockRejectWithoutMutation() {
        val state = f.state()
        val unit = state.fighters.getValue(f.hero)
        for (counter in listOf(Counter(0, 1), Counter(1, 2))) {
            val invalid = state.replace(unit.copy(resources = unit.resources + (pool to counter)))
            assertThrows(IllegalArgumentException::class.java) { feature.use(invalid, f.hero) }
        }
        for ((invalid, actor) in listOf(
            state to f.enemy,
            state to ActorId("absent"),
            state.copy(timedMasteries = TimedMasteries()) to f.hero,
        )) {
            assertFalse(feature.canUse(invalid, actor))
            assertThrows(IllegalArgumentException::class.java) { feature.use(invalid, actor) }
        }
        assertFalse(pool in unit.resources)
    }

    @Test
    fun pendingWindowsDeathAndEveryIncapacitatingConditionBlockActivationAndSpending() {
        val state = f.state()
        val window = f.engine().apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        val dead = state.replace(state.fighters.getValue(f.hero).update(hp = 0, track = DeathTrack(dead = true)))
        val conditions = listOf(Condition.INCAPACITATED, Condition.PARALYZED, Condition.PETRIFIED, Condition.STUNNED, Condition.UNCONSCIOUS)
        val blocked = listOf(window, state.copy(awaitingConcentration = f.attack), dead) + conditions.map { f.condition(state, it, true) }
        for (invalid in blocked) {
            assertFalse(feature.canUse(invalid, f.hero))
            assertFalse(invalid.canTakeNonMagicAction(f.hero))
            assertThrows(IllegalArgumentException::class.java) { feature.use(invalid, f.hero) }
            assertThrows(IllegalArgumentException::class.java) { f.engine().spendNonMagicAction(invalid, f.self) }
        }
    }

    @Test
    fun unusedActionExpiresAtEveryTurnStartIncludingADeadActorsTurn() {
        val activated = feature.use(f.state(), f.hero)
        val enemyTurn = f.start(activated, f.enemy)
        assertEquals(SurgeTurn(), enemyTurn.surgeTurn)
        assertFalse(enemyTurn.hasSurgeAction(f.hero))
        val returned = f.start(enemyTurn, f.hero)
        assertFalse(returned.hasSurgeAction(f.hero))
        assertFalse(feature.canUse(returned, f.hero))
        val dead = activated.replace(activated.fighters.getValue(f.enemy).update(hp = 0, track = DeathTrack(dead = true)))
        assertEquals(SurgeTurn(), f.start(dead, f.enemy).surgeTurn)
    }
}
