package ai.aetherion.domain

import kotlin.math.hypot
import kotlin.math.sqrt

/** Continuous tabletop coordinates in feet. No projection onto a map plane. */
data class Point3(val x: Double, val y: Double, val z: Double) {
    init {
        require(listOf(x, y, z).all { it.isFinite() })
    }
    operator fun minus(other: Point3) = Point3(x - other.x, y - other.y, z - other.z)
    fun dot(other: Point3) = x * other.x + y * other.y + z * other.z

    /** Keep exact ordinary range boundaries. A nested hypot alone can round 60 ft up by one ulp. */
    fun length(): Double {
        val square = dot(this)
        return if (square.isNormalSquare()) sqrt(square) else hypot(hypot(x, y), z)
    }

    fun distance(other: Point3) = (this - other).length()

    private fun Double.isNormalSquare() = isFinite() && this >= java.lang.Double.MIN_NORMAL
}

enum class Cover { NONE, HALF, THREE_QUARTERS, TOTAL }

data class VisiblePosition(val point: Point3, val cover: Cover)
