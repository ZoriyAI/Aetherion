package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageDamageTest {
    private val f = TimedMasteryFixture

    @Test
    fun damageDecisionPrecedesNextAttackerAndMovement() {
        val hurt = attack()
        assertEquals(19, hurt.state.fighters.getValue(f.target).actor.hp.value)
        assertEquals(f.target, hurt.waitingFor)
        assertNull(hurt.state.window)
        assertEquals(30.0, hurt.state.fighters.getValue(f.target).movementLeft)
    }

    @Test
    fun onlyMoverAtExactRevisionCanResumeAndStepIsChargedOnce() {
        val hurt = attack()
        val passage = PassageEngine(f.engine())
        val version = hurt.state.version
        assertThrows(IllegalArgumentException::class.java) { passage.resumeAfterDamage(hurt, f.first, version) }
        assertThrows(IllegalArgumentException::class.java) { passage.resumeAfterDamage(hurt, f.target, version - 1) }
        val next = passage.resumeAfterDamage(hurt, f.target, version)
        assertEquals(f.first, next.waitingFor)
        assertNull(next.pendingDamage)
        assertThrows(IllegalArgumentException::class.java) { passage.resumeAfterDamage(next, f.target, next.state.version) }
        val done = passage.answer(next, f.first, next.state.version, false)
        assertTrue(done.completed)
        assertEquals(25.0, done.state.fighters.getValue(f.target).movementLeft)
        assertEquals(19, done.state.fighters.getValue(f.target).actor.hp.value)
    }

    @Test
    fun concentrationKeepsTheOriginalDamageAndDoesNotSkipTheDecision() {
        val hurt = attack(concentrating = true)
        val passage = PassageEngine(f.engine(15))
        assertEquals(10, hurt.state.impact?.concentrationDc?.value)
        assertThrows(IllegalArgumentException::class.java) { passage.resumeAfterDamage(hurt, f.target, hurt.state.version) }
        val saved = passage.concentration(hurt, f.target, hurt.state.version, 0)
        assertEquals(hurt.pendingDamage, saved.pendingDamage)
        assertEquals(f.target, saved.waitingFor)
        assertEquals(1, saved.state.impact?.taken)
        assertEquals(f.first, passage.resumeAfterDamage(saved, f.target, saved.state.version).waitingFor)
    }

    @Test
    fun missProceedsDirectlyToTheNextReactor() {
        val missed = attack(roll = 1)
        assertNull(missed.pendingDamage)
        assertEquals(f.first, missed.waitingFor)
    }

    private fun attack(concentrating: Boolean = false, roll: Int = 12): PassageProgress {
        val base = f.state()
        val ready = base.replace(base.fighters.getValue(f.first).copy(point = Point3(5.0, 0.0, 0.0)))
        val trigger = f.trigger(f.target, f.target)
        val state = if (concentrating) f.engine().apply(ready, trigger, Effect.StartConcentration(SpellId("focus"))) else ready
        val option = MeleeOption(f.second, Feet(5), f.clear, 0, WeaponStrike(DamageType.PIERCING, null, 1), 0)
        val step = PassageStep(Point3(15.0, 0.0, 0.0), false, listOf(option, option.copy(reactor = f.first)))
        val engine = PassageEngine(f.engine(roll), setOf(f.target))
        val waiting = engine.begin(state, Passage(f.target, trigger.turn, Travel.Walk, listOf(step)))
        return engine.answer(waiting, f.second, waiting.state.version, true)
    }
}
