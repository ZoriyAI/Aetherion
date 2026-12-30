package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Proves both reaction paths through [PassageEngine], including actual resource payment and resumed movement. */
internal class BarbarianFrenzyReactionTest {
    private val f = FrenzyFixture

    @Test
    fun `own turn opportunity attack can declare and consume rider once`() {
        val engine = PassageEngine(f.base.engine(2, 19, 4, 5))
        val waiting = begin(engine, f.state(), Travel.UsingReaction(Feet(5)))
        val done = engine.answer(waiting, f.base.hero, waiting.state.version, true, reckless = true)
        assertTrue(done.completed)
        assertEquals(2, done.state.impact?.firstHitDice)
        assertEquals(12, done.state.impact?.taken)
        assertEquals(0, done.state.fighters.getValue(f.base.hero).resources.getValue(Resource(Pool.REACTION)).left)
        val later = f.damage(f.roll(done.state), faces = intArrayOf(4))
        assertEquals(0, later.impact?.firstHitDice)
    }

    @Test
    fun `opportunity hit on another turn has reckless advantage but no frenzy dice`() {
        val miss = f.damage(f.roll(f.state(), reckless = true, faces = intArrayOf(1, 1)), faces = intArrayOf())
        val otherTurn = f.base.start(miss, f.base.enemy)
        val engine = PassageEngine(f.base.engine(2, 19))
        val waiting = begin(engine, otherTurn, Travel.Walk)
        val done = engine.answer(waiting, f.base.hero, waiting.state.version, true)
        assertTrue(done.completed)
        assertEquals(0, done.state.impact?.firstHitDice)
        assertEquals(3, done.state.impact?.taken)
        assertEquals(0, done.state.fighters.getValue(f.base.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }

    private fun begin(engine: PassageEngine, state: CombatState, travel: Travel): PassageProgress {
        val option = MeleeOption(
            f.base.hero,
            Feet(5),
            f.base.clear,
            0,
            WeaponStrike(DamageType.BLUDGEONING, null, 1),
            0,
            attackAbility = CheckAbility.STR,
        )
        val order = Passage(
            f.base.enemy,
            f.attack.turn,
            travel,
            listOf(PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(option))),
        )
        return engine.begin(state, order)
    }
}
