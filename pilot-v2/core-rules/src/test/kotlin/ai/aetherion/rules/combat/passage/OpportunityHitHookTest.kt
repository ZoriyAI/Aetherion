package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class OpportunityHitHookTest {
    private val f = TimedMasteryFixture
    private val strike = WeaponStrike(DamageType.BLUDGEONING, null, 1)

    @Test
    fun `weapon hit rider runs before step affordability and retains its damage`() {
        for (left in listOf(5.0, 10.0)) {
            val engine = f.engine(12)
            val passage = PassageEngine(engine)
            val base = f.state()
            val start = base.replace(base.fighters.getValue(f.target).copy(movementLeft = left))
            val waiting = passage.begin(start, route())
            var calls = 0
            val done = passage.answer(waiting, f.second, waiting.state.version, true, true, onWeaponHit = { state, trigger ->
                calls++
                assertEquals(Point3(10.0, 0.0, 0.0), state.fighters.getValue(f.target).point)
                engine.apply(state, trigger, Effect.ApplyCondition(Condition.PRONE))
            })
            assertEquals(1, calls)
            assertEquals(1, done.state.impact?.taken)
            assertEquals(0, done.state.fighters.getValue(f.second).resources.getValue(Resource(Pool.REACTION)).left)
            assertEquals(left == 5.0, done.stopped)
            assertEquals(left == 10.0, done.completed)
            assertEquals(if (left == 5.0) 5.0 else 0.0, done.state.fighters.getValue(f.target).movementLeft)
        }
    }

    @Test
    fun `miss and ordinary acceptance do not invoke a weapon rider`() {
        val passage = PassageEngine(f.engine(1))
        val waiting = passage.begin(f.state(), route())
        val miss = passage.answer(waiting, f.second, waiting.state.version, true, true, onWeaponHit = { _, _ -> error("Miss rider") })
        assertTrue(miss.completed)
        assertFalse(Condition.PRONE in miss.state.fighters.getValue(f.target).conditions)
        assertThrows(IllegalArgumentException::class.java) {
            passage.answer(waiting, f.second, waiting.state.version, true, onWeaponHit = { _, _ -> error("Unarmed rider") })
        }
    }

    private fun route(): Passage {
        val weapon = MeleeOption(f.second, Feet(5), f.clear, 0, strike, 0)
        return Passage(
            f.target,
            f.trigger(f.target, f.target).turn,
            Travel.Walk,
            listOf(PassageStep(Point3(15.0, 0.0, 0.0), false, listOf(weapon.copy(alternative = weapon)))),
        )
    }
}
