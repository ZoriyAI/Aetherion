package ai.aetherion.rules

import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class StandingTest {
    private val f = DefensiveActionFixture
    private fun prone(speed: Double = 35.0) = f.condition(f.state(speed), Condition.PRONE, true)

    @Test
    fun `standing rounds down odd current speed and costs no action or roll`() {
        val before = prone()
        assertEquals(17.0, before.standingCost(f.hero, 35.0))
        assertTrue(before.canStand(f.hero, 35.0))
        val after = f.engine().stand(before, f.self, 35.0)
        assertEquals(18.0, after.fighters.getValue(f.hero).movementLeft)
        assertFalse(Condition.PRONE in after.fighters.getValue(f.hero).conditions)
        assertEquals(before.fighters.getValue(f.hero).resources, after.fighters.getValue(f.hero).resources)
        assertEquals(1L, after.version - before.version)
    }

    @Test
    fun `mastery exhaustion and insufficient remaining movement use one cost`() {
        val slow = prone().applyTimedMastery(f.enemy, f.hero, WeaponMastery.SLOW)
        assertEquals(12.0, slow.standingCost(f.hero, 35.0))
        assertEquals(13.0, f.engine().stand(slow, f.self, 35.0).fighters.getValue(f.hero).movementLeft)
        val tired = f.condition(slow, Condition.EXHAUSTION, true)
        assertEquals(10.0, tired.standingCost(f.hero, 35.0))
        val short = tired.payMovement(f.hero, 11.0)
        assertFalse(short.canStand(f.hero, 35.0))
        assertThrows(IllegalArgumentException::class.java) { f.engine().stand(short, f.self, 35.0) }
        assertTrue(Condition.PRONE in short.fighters.getValue(f.hero).conditions)
    }

    @Test
    fun `positive speed can have zero rounded standing cost but zero speed cannot stand`() {
        val before = prone(1.0)
        assertEquals(0.0, before.standingCost(f.hero, 1.0))
        assertTrue(before.canStand(f.hero, 1.0))
        assertEquals(1.0, f.engine().stand(before, f.self, 1.0).fighters.getValue(f.hero).movementLeft)
        assertFalse(prone(0.0).canStand(f.hero, 0.0))
        assertFalse(f.condition(prone(), Condition.GRAPPLED, true).canStand(f.hero, 35.0))
        val pending = f.engine().apply(prone(), f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        assertFalse(pending.canStand(f.hero, 35.0))
    }
}
