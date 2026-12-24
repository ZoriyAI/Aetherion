package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AuditDev5RegressionTest : CombatFixture() {
    @Test
    fun `DEV5-BUG-01 death clears unconscious even when an independent sleep effect was active`() {
        val asleep = initial().step(Effect.ApplyCondition(Condition.UNCONSCIOUS))
        val downed = asleep.step(damage(30))
        faces.addAll(listOf(1, 3))
        val dead = downed.step(Effect.DeathSave(0), self).step(Effect.DeathSave(0), self)
        assertTrue(dead.victim.death.dead)
        assertFalse(Condition.UNCONSCIOUS in dead.victim.conditions)
    }

    @Test
    fun `DEV5-BUG-02 translated grid origin tolerates IEEE-754 rounding while rejecting half cells`() {
        val grid = DistanceMetric.TACTICAL_GRID_5FT
        assertEquals(5.0, grid.feet(Point3(3.2, 0.0, 0.0), Point3(8.2, 0.0, 0.0)))
        val origin = Point3(0.1 + 0.2, 0.0, 0.0)
        val next = Point3(5.3, 5.0, 0.0)
        assertEquals(5.0, grid.feet(origin, next))
        assertThrows(IllegalArgumentException::class.java) {
            grid.feet(origin, Point3(2.8, 0.0, 0.0))
        }
    }
}
