package ai.aetherion.rules

import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import kotlin.math.abs
import kotlin.math.round

/** Distance between occupied positions. This does not grant a path through walls or change spell shapes. */
enum class DistanceMetric {
    EUCLIDEAN_3D,
    TACTICAL_GRID_5FT,
    ;

    /** Compare the rule limit before a distance is rounded for display or movement cost. */
    fun within(from: Point3, to: Point3, limit: Feet): Boolean = when (this) {
        EUCLIDEAN_3D -> AreaOffset(from, to).inSphere(limit.value.toDouble())
        TACTICAL_GRID_5FT -> feet(from, to) <= limit.value
    }

    /** Fear forbids voluntary approach. Compare both distances in the same metric. */
    fun noCloser(origin: Point3, before: Point3, after: Point3): Boolean = when (this) {
        EUCLIDEAN_3D -> AreaOffset(after, origin).atLeastAsFarAs(AreaOffset(before, origin))
        TACTICAL_GRID_5FT -> feet(origin, after) >= feet(origin, before)
    }

    /** Check the current balance before converting the charged step length back to feet. */
    internal fun canSpend(from: Point3, to: Point3, remaining: Double, multiplier: Int): Boolean = when (this) {
        EUCLIDEAN_3D -> AreaOffset(from, to).withinBudget(remaining, multiplier)
        TACTICAL_GRID_5FT -> feet(from, to) * multiplier <= remaining
    }

    fun feet(from: Point3, to: Point3): Double {
        if (this == EUCLIDEAN_3D) return from.distance(to)
        val delta = to - from
        val gx = snapCell(delta.x)
        val gy = snapCell(delta.y)
        val gz = snapCell(delta.z)
        return maxOf(gx, gy, gz)
    }

    private fun snapCell(offset: Double): Double {
        val cells = round(abs(offset) / CELL)
        require(abs(abs(offset) - cells * CELL) <= EPSILON)
        return cells * CELL
    }

    private companion object {
        const val CELL = 5.0
        const val EPSILON = 1e-9
    }
}
