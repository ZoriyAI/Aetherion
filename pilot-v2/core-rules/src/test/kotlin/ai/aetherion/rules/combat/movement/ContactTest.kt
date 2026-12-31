package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises the common touch admission used by class healing and ordinary Help without granting either action. */
internal class ContactTest {
    private val source = TimedMasteryFixture.first
    private val target = TimedMasteryFixture.second

    @Test
    fun `contact includes exactly five feet but rejects a larger Euclidean distance`() {
        assertTrue(state(Point3(5.0, 0.0, 0.0)).hasContact(source, target))
        assertFalse(state(Point3(5.0001, 0.0, 0.0)).hasContact(source, target))
    }

    @Test
    fun `grid contact uses its existing diagonal metric rather than Euclidean reach`() {
        val diagonal = state(Point3(5.0, 5.0, 0.0))
        assertFalse(diagonal.hasContact(source, target))
        assertTrue(diagonal.copy(metric = DistanceMetric.TACTICAL_GRID_5FT).hasContact(source, target))
    }

    @Test
    fun `only confirmed directed paths establish contact and total cover blocks it`() {
        val base = state(Point3(5.0, 0.0, 0.0))
        assertFalse(base.copy(lines = emptyMap()).hasContact(source, target))
        val reverse = base.copy(lines = mapOf((target to source) to TimedMasteryFixture.clear))
        assertFalse(reverse.hasContact(source, target))
        assertFalse(base.copy(lines = mapOf((source to target) to SightLine(Cover.TOTAL, false))).hasContact(source, target))
        assertTrue(base.copy(lines = mapOf((source to target) to SightLine(Cover.HALF, true))).hasContact(source, target))
    }

    @Test
    fun `known self contact needs no path while unknown actors never establish contact`() {
        val base = state(Point3(5.0, 0.0, 0.0)).copy(lines = emptyMap())
        assertTrue(base.hasContact(source, source))
        val missing = ActorId("missing-contact")
        assertFalse(base.hasContact(missing, missing))
        assertFalse(base.hasContact(source, missing))
        assertFalse(base.hasContact(missing, target))
    }

    private fun state(point: Point3): CombatState {
        val base = TimedMasteryFixture.state().copy(metric = DistanceMetric.EUCLIDEAN_3D)
        return base.replace(base.fighters.getValue(target).copy(point = point)).copy(
            lines = mapOf((source to target) to TimedMasteryFixture.clear),
        )
    }
}
