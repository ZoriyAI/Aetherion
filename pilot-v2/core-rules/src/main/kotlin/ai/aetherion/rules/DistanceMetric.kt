package ai.aetherion.rules

import ai.aetherion.domain.Point3
import kotlin.math.abs

/** Distance between occupied positions. This does not grant a path through walls or change spell shapes. */
enum class DistanceMetric {
    EUCLIDEAN_3D,
    TACTICAL_GRID_5FT,
    ;

    fun feet(from: Point3, to: Point3): Double {
        if (this == EUCLIDEAN_3D) return from.distance(to)
        val delta = to - from
        // A grid may have a translated origin, but an offset between cell centres is a whole number of cells.
        require(delta.x % CELL == 0.0 && delta.y % CELL == 0.0 && delta.z % CELL == 0.0)
        return maxOf(abs(delta.x), abs(delta.y), abs(delta.z))
    }

    private companion object {
        const val CELL = 5.0
    }
}
