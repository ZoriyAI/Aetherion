package ai.aetherion.rules

import ai.aetherion.domain.Point3
import kotlin.math.abs
import kotlin.math.round

/** Distance between occupied positions. This does not grant a path through walls or change spell shapes. */
enum class DistanceMetric {
    EUCLIDEAN_3D,
    TACTICAL_GRID_5FT,
    ;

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
