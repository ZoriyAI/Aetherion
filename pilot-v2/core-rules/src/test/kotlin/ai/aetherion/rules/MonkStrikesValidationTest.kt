package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class MonkStrikesValidationTest {
    private val f = DefensiveActionFixture
    private val monk = MonkStrikes(CharacterLevel(2), true)
    private val focus = Resource(Pool.FOCUS)
    private val bonus = Resource(Pool.BONUS_ACTION)

    @Test
    fun blockedTurnsAndPendingDecisionsRejectEveryCostBeforeDiceOrResources() {
        val state = f.state()
        val window = f.engine().apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        val dead = state.replace(state.fighters.getValue(f.hero).update(hp = 0, track = DeathTrack(dead = true)))
        val resistance = state.copy(
            awaitingConcentration = f.attack,
            test = TestResult(f.attack, RollKind.CONCENTRATION, 1, 1, 10, false),
        )
        val conditions = listOf(Condition.INCAPACITATED, Condition.PARALYZED, Condition.PETRIFIED, Condition.STUNNED, Condition.UNCONSCIOUS)
        val blocked = listOf(window, dead, resistance, state.copy(awaitingConcentration = f.attack)) +
            conditions.map { f.condition(state, it, true) } +
            listOf(state.copy(timedMasteries = TimedMasteries()), f.start(state, f.enemy))
        for (invalid in blocked) {
            assertTrue(monk.legal(invalid, f.hero, true).isEmpty())
            for (cost in MonkCost.entries) {
                assertThrows(IllegalArgumentException::class.java) {
                    monk.pay(invalid, f.hero, true, cost, f.engine(), f.self)
                }
            }
            assertEquals(Counter(1, 1), invalid.fighters.getValue(f.hero).resources.getValue(bonus))
            assertFalse(focus in invalid.fighters.getValue(f.hero).resources)
        }
    }

    @Test
    fun emptyFocusAndAbsentBudgetRejectPaidChoicesWithoutBorrowingAnAction() {
        val state = withFocus(Counter(0, 2))
        assertEquals(setOf(MonkCost.ACTION, MonkCost.BONUS), monk.legal(state, f.hero, false))
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(state, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        }
        assertEquals(state, monk.pay(state, f.hero, true, MonkCost.FOLLOW, f.engine(), f.self))
        val unit = state.fighters.getValue(f.hero)
        val noBonus = state.replace(unit.copy(resources = unit.resources - bonus))
        assertEquals(setOf(MonkCost.ACTION), monk.legal(noBonus, f.hero, false))
        assertEquals(Counter(0, 2), state.fighters.getValue(f.hero).resources.getValue(focus))
    }

    @Test
    fun malformedFocusCounterWrongActorAndUnverifiedFollowAreRejected() {
        val malformed = withFocus(Counter(1, 3))
        assertThrows(IllegalArgumentException::class.java) { monk.legal(malformed, f.hero, false) }
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(malformed, f.hero, false, MonkCost.FLURRY, f.engine(), f.self)
        }
        val state = f.state()
        assertTrue(monk.legal(state, ActorId("absent"), true).isEmpty())
        assertTrue(monk.legal(state, f.enemy, true).isEmpty())
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(state, f.hero, true, MonkCost.FLURRY, f.engine(), f.attack)
        }
        assertThrows(IllegalArgumentException::class.java) {
            monk.pay(state, f.hero, false, MonkCost.FOLLOW, f.engine(), f.self)
        }
    }

    private fun withFocus(counter: Counter): CombatState {
        val state = f.state()
        val unit = state.fighters.getValue(f.hero)
        return state.replace(unit.copy(resources = unit.resources + (focus to counter)))
    }
}
