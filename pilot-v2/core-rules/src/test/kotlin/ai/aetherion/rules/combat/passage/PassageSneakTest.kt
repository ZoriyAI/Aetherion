package ai.aetherion.rules

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageSneakTest {
    private val f = TimedMasteryFixture
    private val sneak = SneakAttack(1, setOf(f.first))
    private val strike = WeaponStrike(DamageType.PIERCING, DamageDice(DiceCount(1), DieSides(4)), null)

    @Test
    fun `hit pauses before damage movement or next reactor and resumes with current dice`() {
        val paused = pause(secondReactor = true)
        assertEquals(f.second, paused.waitingFor)
        assertEquals(20, paused.state.fighters.getValue(f.target).actor.hp.value)
        assertEquals(Point3(10.0, 0.0, 0.0), paused.state.fighters.getValue(f.target).point)
        assertEquals(30.0, paused.state.fighters.getValue(f.target).movementLeft)
        assertEquals(0, paused.state.fighters.getValue(f.second).resources.getValue(Resource(Pool.REACTION)).left)
        assertNull(paused.state.impact)
        assertNull(paused.state.window)
        val engine = PassageEngine(f.engine(2, 4))
        val next = engine.finishSneak(paused, f.second, paused.state.version, true)
        assertNull(next.pendingSneak)
        assertEquals(8, next.state.impact?.taken)
        assertEquals(f.first, next.waitingFor)
        assertEquals(Point3(10.0, 0.0, 0.0), next.state.fighters.getValue(f.target).point)
        assertEquals(setOf(f.second), next.state.sneakAttackUsed)
        val done = engine.answer(next, f.first, next.state.version, false)
        assertTrue(done.completed)
        assertEquals(25.0, done.state.fighters.getValue(f.target).movementLeft)
        assertEquals(1, done.state.fighters.getValue(f.first).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `declining extra damage keeps the hit reaction and mastery without consuming sneak`() {
        val paused = pause(mastery = WeaponMastery.SLOW)
        val done = PassageEngine(f.engine(2)).finishSneak(paused, f.second, paused.state.version, false)
        assertEquals(4, done.state.impact?.taken)
        assertTrue(done.state.sneakAttackUsed.isEmpty())
        assertTrue(done.completed)
        assertEquals(0, done.state.fighters.getValue(f.second).resources.getValue(Resource(Pool.REACTION)).left)
        assertTrue(done.state.timedMasteries.effects.any { it.source == f.second && it.target == f.target })
    }

    @Test
    fun `critical hit retains original attack and doubles weapon and sneak dice`() {
        val paused = pause(face = 20)
        val done = PassageEngine(f.engine(2, 3, 4, 5)).finishSneak(paused, f.second, paused.state.version, true)
        assertEquals(16, done.state.impact?.taken)
        assertTrue(paused.state.test?.critical == true)
    }

    @Test
    fun `stale or wrong attacker cannot resolve the committed hit`() {
        val paused = pause()
        val engine = PassageEngine(f.engine())
        assertThrows(IllegalArgumentException::class.java) {
            engine.finishSneak(paused, f.first, paused.state.version, true)
        }
        assertThrows(IllegalArgumentException::class.java) {
            engine.finishSneak(paused, f.second, paused.state.version - 1, true)
        }
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(paused, f.second, paused.state.version, true)
        }
    }

    @Test
    fun `miss does not offer sneak or roll damage`() {
        val result = pause(face = 1)
        assertNull(result.pendingSneak)
        assertTrue(result.completed)
        assertEquals(20, result.state.fighters.getValue(f.target).actor.hp.value)
        assertFalse(result.state.test?.success == true)
    }

    @Test
    fun `weapon rider is reattached after the decision without retaining a callback`() {
        val paused = pause(rider = { _, _ -> error("Old engine rider must not survive") })
        assertTrue(requireNotNull(paused.pendingSneak).needsWeaponHit)
        val combat = f.engine(2, 4)
        val engine = PassageEngine(combat)
        assertThrows(IllegalArgumentException::class.java) {
            engine.finishSneak(paused, f.second, paused.state.version, true)
        }
        var calls = 0
        val done = engine.finishSneak(paused, f.second, paused.state.version, true) { state, trigger ->
            calls++
            combat.apply(state, trigger, Effect.ApplyCondition(Condition.PRONE))
        }
        assertEquals(1, calls)
        assertNotNull(done.state.impact)
        assertTrue(Condition.PRONE in done.state.fighters.getValue(f.target).conditions)
        assertEquals(20.0, done.state.fighters.getValue(f.target).movementLeft)
    }

    private fun pause(
        face: Int = 12,
        secondReactor: Boolean = false,
        mastery: WeaponMastery? = null,
        rider: ((CombatState, Trigger) -> CombatState)? = null,
    ): PassageProgress {
        val base = f.state()
        val state = base.replace(base.fighters.getValue(f.first).copy(point = Point3(5.0, 0.0, 0.0)))
        val option = MeleeOption(f.second, Feet(5), f.clear, 0, strike, 2)
        val options = listOf(option.copy(alternative = option)) + if (secondReactor) listOf(option.copy(reactor = f.first)) else emptyList()
        val route =
            Passage(f.target, f.trigger(f.target, f.target).turn, Travel.Walk, listOf(PassageStep(Point3(15.0, 0.0, 0.0), false, options)))
        val engine = PassageEngine(f.engine(face))
        val waiting = engine.begin(state, route)
        return engine.answer(waiting, f.second, waiting.state.version, true, true, mastery, rider, sneak = sneak)
    }
}
