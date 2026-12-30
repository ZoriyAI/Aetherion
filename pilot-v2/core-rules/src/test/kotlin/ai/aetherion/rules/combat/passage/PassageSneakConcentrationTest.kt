package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageSneakConcentrationTest {
    @Test
    fun `combined damage creates one concentration check before resuming the retained step`() {
        val f = TimedMasteryFixture
        val base = f.state()
        val state = base.replace(base.fighters.getValue(f.first).copy(point = Point3(5.0, 0.0, 0.0)))
        val focused = f.engine().apply(state, f.trigger(f.target, f.target), Effect.StartConcentration(SpellId("focus")))
        val weapon = MeleeOption(f.second, Feet(5), f.clear, 0, WeaponStrike(DamageType.PIERCING, null, 1), 0)
        val step = PassageStep(Point3(15.0, 0.0, 0.0), false, listOf(weapon.copy(alternative = weapon)))
        val passage = PassageEngine(f.engine(12))
        val waiting = passage.begin(focused, Passage(f.target, f.trigger(f.target, f.target).turn, Travel.Walk, listOf(step)))
        val hit = passage.answer(waiting, f.second, waiting.state.version, true, true, sneak = SneakAttack(1, setOf(f.first)))
        assertNull(hit.state.awaitingConcentration)
        val hurt = PassageEngine(f.engine(4)).finishSneak(hit, f.second, hit.state.version, true)
        assertEquals(5, hurt.state.impact?.taken)
        assertEquals(10, hurt.state.impact?.concentrationDc?.value)
        assertEquals(f.target, hurt.waitingFor)
        assertEquals(Point3(10.0, 0.0, 0.0), hurt.state.fighters.getValue(f.target).point)
        assertNull(hurt.pendingSneak)
        val done = PassageEngine(f.engine(15)).concentration(hurt, f.target, hurt.state.version, 0)
        assertTrue(done.completed)
        assertEquals(listOf(SpellId("focus")), done.state.fighters.getValue(f.target).actor.activeConcentrations)
        assertEquals(25.0, done.state.fighters.getValue(f.target).movementLeft)
    }
}
