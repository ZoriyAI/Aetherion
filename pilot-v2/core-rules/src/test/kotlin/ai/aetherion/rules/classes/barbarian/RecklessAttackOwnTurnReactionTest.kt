package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RecklessAttackOwnTurnReactionTest {
    private val f = DefensiveActionFixture

    @Test
    fun `first opportunity attack on own turn can explicitly declare reckless`() {
        val engine = PassageEngine(f.engine(2, 19))
        val waiting = begin(engine)
        val done = engine.answer(waiting, f.hero, waiting.state.version, true, reckless = true)
        assertTrue(done.completed)
        assertTrue(done.state.isReckless(f.hero))
        assertEquals(setOf(f.hero), done.state.recklessAttacks.attacksMade)
        assertEquals(1, done.state.impact?.taken)
        assertEquals(0, done.state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `omitting reckless on first own turn reaction keeps ordinary roll and closes declaration`() {
        val engine = PassageEngine(f.engine(2))
        val waiting = begin(engine)
        val done = engine.answer(waiting, f.hero, waiting.state.version, true)
        assertTrue(done.completed)
        assertFalse(done.state.isReckless(f.hero))
        assertFalse(done.state.canDeclareReckless(f.hero))
        assertEquals(setOf(f.hero), done.state.recklessAttacks.attacksMade)
        assertNull(done.state.impact)
    }

    @Test
    fun `later own turn reaction cannot declare reckless and rejects before any dice`() {
        val first = f.engine(2).apply(f.state(), f.self.copy(target = f.enemy), Effect.AttackRoll(0, f.clear))
        val engine = PassageEngine(f.engine())
        val waiting = begin(engine, first)
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(waiting, f.hero, waiting.state.version, true, reckless = true)
        }
        assertFalse(waiting.state.isReckless(f.hero))
        assertEquals(1, waiting.state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `reaction on another turn cannot declare reckless and rejects before any dice`() {
        val engine = PassageEngine(f.engine())
        val waiting = begin(engine, f.start(f.state(), f.enemy), Travel.Walk)
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(waiting, f.hero, waiting.state.version, true, reckless = true)
        }
        assertTrue(waiting.state.recklessAttacks.attacksMade.isEmpty())
        assertEquals(1, waiting.state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `declining opportunity attack cannot declare reckless or consume declaration`() {
        val engine = PassageEngine(f.engine())
        val waiting = begin(engine)
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(waiting, f.hero, waiting.state.version, false, reckless = true)
        }
        val declined = engine.answer(waiting, f.hero, waiting.state.version, false)
        assertTrue(declined.completed)
        assertFalse(declined.state.isReckless(f.hero))
        assertTrue(declined.state.canDeclareReckless(f.hero))
        assertEquals(1, declined.state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    private fun begin(
        engine: PassageEngine,
        state: CombatState = f.state(),
        travel: Travel = Travel.UsingReaction(Feet(5)),
    ): PassageProgress {
        val option = MeleeOption(
            f.hero,
            Feet(5),
            f.clear,
            0,
            WeaponStrike(DamageType.BLUDGEONING, null, 1),
            0,
            attackAbility = CheckAbility.STR,
        )
        val order = Passage(
            f.enemy,
            f.self.turn,
            travel,
            listOf(PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(option))),
        )
        return engine.begin(state, order)
    }
}
