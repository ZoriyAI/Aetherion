package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BarbarianRageTest {
    private val f = DefensiveActionFixture
    private val rage = BarbarianRage(CharacterLevel(1))
    private val stock = Resource(Pool.RAGE)
    private val bonus = Resource(Pool.BONUS_ACTION)

    @Test
    fun `levels one and two receive two uses without inventing persistent stock on read`() {
        for (level in 1..2) {
            val rule = BarbarianRage(CharacterLevel(level))
            val unit = f.state().fighters.getValue(f.hero)
            assertEquals(Counter(2, 2), rule.uses(unit))
            assertEquals(2, rule.damageBonus)
            assertFalse(stock in unit.resources)
        }
        assertThrows(IllegalArgumentException::class.java) { BarbarianRage(CharacterLevel(3)) }
    }

    @Test
    fun `start spends one rage and bonus action drops concentration and leaves ordinary action`() {
        val engine = f.engine()
        val before = engine.apply(f.state(), f.self, Effect.StartConcentration(SpellId("spell:test")))
        val next = rage.start(before, f.hero, false)
        val unit = next.fighters.getValue(f.hero)
        assertTrue(unit.isRaging)
        assertEquals(Counter(1, 2), rage.uses(unit))
        assertEquals(0, unit.resources.getValue(bonus).left)
        assertEquals(1, unit.resources.getValue(Resource(Pool.ACTION)).left)
        assertTrue(unit.actor.activeConcentrations.isEmpty())
        assertEquals(1, rage.remainingOwnTurns(next, f.hero))
        assertEquals(before.version + 1, next.version)
        assertFalse(rage.canStart(next, f.hero, false))
        assertThrows(IllegalArgumentException::class.java) {
            engine.apply(next, f.self, Effect.StartConcentration(SpellId("spell:test")))
        }
        assertThrows(IllegalArgumentException::class.java) {
            engine.apply(next, f.self, Effect.CastWithSlot(SpellCircle(1)))
        }
    }

    @Test
    fun `heavy armor empty stock malformed stock wrong actor or pending window reject before spending`() {
        val state = f.state()
        assertFalse(rage.canStart(state, f.hero, true))
        assertThrows(IllegalArgumentException::class.java) { rage.start(state, f.hero, true) }
        for (counter in listOf(Counter(0, 2), Counter(1, 3))) {
            val unit = state.fighters.getValue(f.hero)
            val invalid = state.replace(unit.copy(resources = unit.resources + (stock to counter)))
            assertThrows(IllegalArgumentException::class.java) { rage.start(invalid, f.hero, false) }
        }
        for ((invalid, actor) in listOf(
            state to f.enemy,
            state to ActorId("missing"),
            state.copy(awaitingConcentration = f.attack) to f.hero,
            f.engine().apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1))) to f.hero,
        )) {
            assertFalse(rage.canStart(invalid, actor, false))
            assertThrows(IllegalArgumentException::class.java) { rage.start(invalid, actor, false) }
        }
        assertFalse(stock in state.fighters.getValue(f.hero).resources)
    }

    @Test
    fun `every incapacitating condition ends rage and removal cannot restore it`() {
        for (condition in listOf(
            Condition.INCAPACITATED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.STUNNED,
            Condition.UNCONSCIOUS,
        )) {
            val active = rage.start(f.state(), f.hero, false)
            val ended = f.condition(active, condition, true)
            assertNull(ended.fighters.getValue(f.hero).rage)
            assertFalse(rage.canStart(ended, f.hero, false))
            assertNull(f.condition(ended, condition, false).fighters.getValue(f.hero).rage)
        }
        val active = rage.start(f.state(), f.hero, false)
        val dead = active.fighters.getValue(f.hero).update(hp = 0, track = DeathTrack(dead = true))
        assertNull(dead.rage)
        assertNull(rage.end(active, f.hero).fighters.getValue(f.hero).rage)
    }
}
