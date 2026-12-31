package ai.aetherion.rules

import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellAreaSpec
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The scale of a direction vector cannot change spell reach or erase a nonzero distance. */
internal class SpatialPrecisionTest {
    private val origin = Point3(0.0, 0.0, 0.0)

    @Test
    fun rangeKeepsAnExactSixtyFootBoundaryInAllThreeAxes() {
        val corner = Point3(-56.0, -20.0, -8.0)
        assertEquals(60.0, DistanceMetric.EUCLIDEAN_3D.feet(origin, corner))
        assertEquals(60.0, corner.distance(origin))
        assertEquals(0.0, corner.distance(corner))
    }

    @Test
    fun representableLengthsSurviveBothUnderflowAndOverflowOfTheirSquare() {
        for (scale in listOf(1e-200, 1e200, 1e-300, 1e300)) {
            val point = Point3(3 * scale, 4 * scale, 12 * scale)
            assertEquals(13 * scale, origin.distance(point), 1e-13 * scale)
        }
    }

    @Test
    fun obliqueEndPlaneIncludesTheBorderButNotTheNextCoordinate() {
        val length = Feet(60)
        val shapes = listOf(SpellAreaSpec.Line(length, Feet(5)), SpellAreaSpec.Cone(length))
        val axes = listOf(Point3(56.0, 20.0, 8.0), Point3(56e200, 20e200, 8e200), Point3(56e-200, 20e-200, 8e-200))
        for (shape in shapes) {
            for (axis in axes) {
                val placed = Placement(shape, listOf(origin), axis)
                assertTrue(placed.contains(axes.first()) { _, _ -> true })
                assertTrue(placed.contains(axes.first().copy(x = Math.nextDown(56.0))) { _, _ -> true })
                assertFalse(placed.contains(axes.first().copy(x = Math.nextUp(56.0))) { _, _ -> true })
                assertFalse(placed.contains(axes.first()) { _, _ -> false })
            }
        }
    }

    @Test
    fun lineAndConeRespectOriginAndTheNextPointPastTheirSides() {
        val axis = Point3(1.0, 0.0, 0.0)
        val line = Placement(SpellAreaSpec.Line(Feet(60), Feet(5)), listOf(origin), axis)
        val cone = Placement(SpellAreaSpec.Cone(Feet(60)), listOf(origin), axis)
        for (placed in listOf(line, cone)) {
            assertFalse(placed.contains(origin) { _, _ -> true })
            val included = Placement(placed.spec, listOf(origin), axis, includeOrigin = true)
            assertTrue(included.contains(origin) { _, _ -> true })
            assertFalse(included.contains(origin) { _, _ -> false })
            assertTrue(placed.contains(Point3(5.0, 2.5, 0.0)) { _, _ -> true })
            assertFalse(placed.contains(Point3(5.0, Math.nextUp(2.5), 0.0)) { _, _ -> true })
            assertFalse(placed.contains(Point3(-Double.MIN_VALUE, 0.0, 0.0)) { _, _ -> true })
        }
    }

    @Test
    fun translatedBoundariesDoNotRoundAwayTheFirstPointOutside() {
        val center = Point3(-60.0, 0.0, 0.0)
        val shapes = listOf(
            SpellAreaSpec.Sphere(Feet(60)),
            SpellAreaSpec.Cylinder(Feet(60), Feet(5)),
            SpellAreaSpec.Line(Feet(60), Feet(5)),
        )
        for (shape in shapes) {
            val placed = Placement(shape, listOf(center), Point3(1.0, 0.0, 0.0))
            assertTrue(placed.contains(origin) { _, _ -> true })
            assertFalse(placed.contains(origin.copy(x = Double.MIN_VALUE)) { _, _ -> true })
        }
    }

    @Test
    fun aCubeUsesItsChosenFacePointForCoverAndOriginInclusion() {
        val center = Point3(-60.0, 0.0, 0.0)
        val cube = SpellAreaSpec.Cube(Feet(120))
        val face = Point3(-120.0, 3.0, -5.0)
        val placed = Placement(cube, listOf(center), cubeOrigin = face)
        assertThrows(IllegalArgumentException::class.java) { Placement(cube, listOf(center), cubeOrigin = center) }
        assertThrows(IllegalArgumentException::class.java) { Placement(cube, listOf(center), cubeOrigin = face.copy(y = 61.0)) }
        assertTrue(placed.contains(center) { start, _ -> start == face })
        assertTrue(placed.contains(origin) { start, _ -> start == face })
        assertFalse(placed.contains(origin.copy(x = Double.MIN_VALUE)) { _, _ -> true })
        assertFalse(placed.contains(face) { _, _ -> true })
        val included = Placement(cube, listOf(center), includeOrigin = true, cubeOrigin = face)
        assertTrue(included.contains(face) { _, _ -> true })
        assertFalse(included.contains(center) { _, _ -> false })
        val sphere = SpellAreaSpec.Sphere(Feet(60))
        assertThrows(IllegalArgumentException::class.java) { Placement(sphere, listOf(center), includeOrigin = true) }
        assertTrue(Placement(sphere, listOf(center)).contains(center) { _, _ -> true })
    }

    @Test
    fun aLineHasTheSameReachForTinyAndLargeDirections() {
        val area = SpellAreaSpec.Line(Feet(60), Feet(5))
        assertThrows(IllegalArgumentException::class.java) { Placement(area, listOf(origin), origin) }
        for (scale in listOf(1.0, 1e-200, 1e200, 1e-300, 1e300, Double.MIN_VALUE, Double.MAX_VALUE)) {
            val line = Placement(area, listOf(origin), Point3(scale, 0.0, 0.0))
            assertTrue(line.contains(Point3(60.0, 2.5, 0.0)) { _, _ -> true })
            assertFalse(line.contains(Point3(61.0, 0.0, 0.0)) { _, _ -> true })
            assertFalse(line.contains(Point3(10.0, 3.0, 0.0)) { _, _ -> true })
        }
    }
}

/** The reference set is generated with integer arithmetic, independently of the placement algorithm. */
internal class IntegerEndpointTest {
    private val origin = Point3(0.0, 0.0, 0.0)

    @Test
    fun everyIntegerRayOfLengthSixtyStopsAtItsEndpoint() {
        val length = Feet(60)
        val line = SpellAreaSpec.Line(length, Feet(5))
        val cone = SpellAreaSpec.Cone(length)
        val endpoints = integerEndpoints(length.value)
        assertEquals(150, endpoints.size)
        for (point in endpoints) {
            for (scale in listOf(-200, 0, 200)) {
                val axis = point.rescaled(scale)
                checkEndpoint(line, point, axis)
                checkEndpoint(cone, point, axis)
            }
        }
    }

    private fun checkEndpoint(shape: SpellAreaSpec, point: Point3, axis: Point3) {
        val placed = Placement(shape, listOf(origin), axis)
        assertTrue(placed.contains(point) { _, _ -> true }, "$shape $axis on plane")
        assertFalse(placed.contains(point.beyond()) { _, _ -> true }, "$shape $axis beyond plane")
    }

    private fun integerEndpoints(radius: Int) = buildList {
        val range = -radius..radius
        for (x in range) {
            for (y in range) {
                val remaining = radius * radius - x * x - y * y
                range.filter { z -> z * z == remaining }.forEach { z ->
                    add(Point3(x.toDouble(), y.toDouble(), z.toDouble()))
                }
            }
        }
    }

    private fun Point3.rescaled(power: Int): Point3 {
        fun scale(value: Double) = "${value}e$power".toDouble()
        return Point3(scale(x), scale(y), scale(z))
    }

    private fun Point3.beyond() = when {
        x != 0.0 -> copy(x = Math.nextAfter(x, 2 * x))
        y != 0.0 -> copy(y = Math.nextAfter(y, 2 * y))
        else -> copy(z = Math.nextAfter(z, 2 * z))
    }
}
