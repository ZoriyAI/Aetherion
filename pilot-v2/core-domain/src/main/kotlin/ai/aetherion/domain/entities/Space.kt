package ai.aetherion.domain

/** Continuous tabletop coordinates in feet. No projection onto a map plane. */
data class Point3(val x: Double, val y: Double, val z: Double) {
    init {
        require(listOf(x, y, z).all { it.isFinite() })
    }
    operator fun minus(other: Point3) = Point3(x - other.x, y - other.y, z - other.z)
    fun dot(other: Point3) = x * other.x + y * other.y + z * other.z
    fun distance(other: Point3): Double {
        val delta = this - other
        return kotlin.math.sqrt(delta.dot(delta))
    }
}

enum class Cover { NONE, HALF, THREE_QUARTERS, TOTAL }

data class VisiblePosition(val point: Point3, val cover: Cover)
