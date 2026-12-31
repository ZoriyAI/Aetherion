package ai.aetherion.rules

import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DistanceMetricBoundaryTest {
    private val origin = Point3(0.0, 0.0, 0.0)
    private val continuous = DistanceMetric.EUCLIDEAN_3D
    private val grid = DistanceMetric.TACTICAL_GRID_5FT

    @Test
    fun savedCoordinatesAreComparedBeforeSubtractionAndBeforeTakingRoots() {
        val start = Point3(0.1, 0.9, 0.0)
        assertTrue(continuous.within(start, Point3(3.1, 4.9, 0.0), Feet(5)))
        assertFalse(continuous.within(start, Point3(3.1, 4.9, 1e-8), Feet(5)))
        assertFalse(continuous.within(origin, Point3(0.0, 0.0, Double.MIN_VALUE), Feet(0)))
        val far = Point3(Double.MAX_VALUE, 0.0, 0.0)
        assertFalse(continuous.within(far, Point3(-Double.MAX_VALUE, 0.0, 0.0), Feet(Int.MAX_VALUE)))
    }

    @Test
    fun approachingFearCannotHideInRoundedEquality() {
        val before = Point3(60.0, 1e-7, 0.0)
        val after = Point3(60.0, 0.0, 0.0)
        assertFalse(continuous.within(origin, before, Feet(60)))
        assertFalse(continuous.noCloser(origin, before, after))
        assertTrue(continuous.noCloser(origin, after, before))
        assertTrue(continuous.noCloser(origin, after, Point3(0.0, 0.0, 60.0)))
    }

    @Test
    fun diagonalGridStepsRemainOneCellAndGridFearHasItsOwnMetric() {
        val edge = Point3(5.0, 5.0, 0.0)
        assertTrue(grid.within(origin, edge, Feet(5)))
        assertFalse(continuous.within(origin, edge, Feet(5)))
        assertTrue(grid.noCloser(origin, edge, Point3(5.0, 0.0, 0.0)))
        assertTrue(grid.canSpend(origin, edge, 10.0, 2))
        assertThrows(IllegalArgumentException::class.java) { grid.within(origin, Point3(4.9, 5.0, 0.0), Feet(5)) }
    }

    @Test
    fun terrainAndCrawlingApplyToTheWholeStepBeforeBudgetAdmission() {
        for (multiplier in 1..3) {
            val remaining = 30.0 * multiplier
            assertTrue(continuous.canSpend(origin, Point3(30.0, 0.0, 0.0), remaining, multiplier))
            assertFalse(continuous.canSpend(origin, Point3(30.0, 1e-7, 0.0), remaining, multiplier))
        }
    }
}
