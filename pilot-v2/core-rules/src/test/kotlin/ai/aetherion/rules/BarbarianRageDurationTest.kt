package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DifficultyClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BarbarianRageDurationTest {
    private val f = DefensiveActionFixture
    private val rage = BarbarianRage(CharacterLevel(2))
    private val attack = f.self.copy(target = f.enemy)

    private fun active() = rage.start(f.state(), f.hero, false)
    private fun later(state: CombatState) = f.start(f.start(state, f.enemy), f.hero)

    @Test
    fun `rage survives next own turn start and ends when that turn closes`() {
        val active = active()
        assertFalse(rage.canExtend(active, f.hero))
        val next = later(active)
        assertTrue(next.fighters.getValue(f.hero).isRaging)
        assertEquals(0, rage.remainingOwnTurns(next, f.hero))
        assertNull(f.start(next, f.enemy).fighters.getValue(f.hero).rage)
    }

    @Test
    fun `bonus action extends on later own turn without spending another use`() {
        val next = later(active())
        assertTrue(rage.canExtend(next, f.hero))
        val extended = rage.extend(next, f.hero)
        assertEquals(1, rage.remainingOwnTurns(extended, f.hero))
        assertFalse(rage.canExtend(extended, f.hero))
        assertEquals(Counter(1, 2), rage.uses(extended.fighters.getValue(f.hero)))
        assertEquals(0, extended.fighters.getValue(f.hero).resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertTrue(later(extended).fighters.getValue(f.hero).isRaging)
        assertNull(f.start(later(extended), f.enemy).fighters.getValue(f.hero).rage)
    }

    @Test
    fun `enemy attack extends even on natural one and allied attack does not`() {
        val next = later(active())
        val missed = f.engine(1).apply(next, attack, Effect.AttackRoll(0, f.clear, rageEnemy = true))
        assertFalse(requireNotNull(missed.test).success)
        assertEquals(1, rage.remainingOwnTurns(missed, f.hero))
        assertFalse(rage.canExtend(missed, f.hero))
        assertThrows(IllegalArgumentException::class.java) { rage.extend(missed, f.hero) }
        assertEquals(1, missed.fighters.getValue(f.hero).resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        val allied = f.engine(1).apply(next, attack, Effect.AttackRoll(0, f.clear))
        assertEquals(0, rage.remainingOwnTurns(allied, f.hero))
        val first = f.engine(1).apply(active(), attack, Effect.AttackRoll(0, f.clear, rageEnemy = true))
        assertEquals(1, rage.remainingOwnTurns(first, f.hero))
        val enemyTurn = f.start(active(), f.enemy)
        val before = enemyTurn.fighters.getValue(f.hero).rage
        val reaction = f.engine(1).apply(enemyTurn, attack, Effect.AttackRoll(0, f.clear, rageEnemy = true))
        assertEquals(before, reaction.fighters.getValue(f.hero).rage)
        assertFalse(rage.canExtend(reaction, f.hero))
    }

    @Test
    fun `forcing enemy save extends regardless of success but self saves do not`() {
        val next = later(active())
        val forced = f.engine(20).apply(next, attack, Effect.SavingThrow(0, DifficultyClass(10), rageEnemy = true))
        assertTrue(requireNotNull(forced.test).success)
        assertEquals(1, rage.remainingOwnTurns(forced, f.hero))
        assertFalse(rage.canExtend(forced, f.hero))
        val self = f.engine(20).apply(next, f.self, Effect.SavingThrow(0, DifficultyClass(10), rageEnemy = true))
        assertEquals(0, rage.remainingOwnTurns(self, f.hero))
    }

    @Test
    fun `continuous extensions cannot exceed one hundred rounds`() {
        var state = active()
        repeat(99) {
            state = later(state)
            assertTrue(state.fighters.getValue(f.hero).isRaging)
            state = rage.extend(state, f.hero)
        }
        assertEquals(100, state.timedMasteries.turnsStarted.getValue(f.hero).value)
        assertNull(later(state).fighters.getValue(f.hero).rage)
    }
}
