package ai.aetherion.rules

import ai.aetherion.domain.Cover
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import kotlin.math.abs
import kotlin.math.sqrt
import ai.aetherion.domain.SpellAreaSpec as Area

data class Flight(val flying: Boolean, val hover: Boolean, val speed: Feet) {
    fun falls(prone: Boolean, incapacitated: Boolean = false) = flying && !hover && (prone || incapacitated || speed.value == 0)
}

data class SightLine(val cover: Cover, val obscured: Boolean) {
    val directPath get() = cover != Cover.TOTAL
    val visible get() = directPath && !obscured
    val defenseBonus get() = when (cover) {
        Cover.HALF -> 2
        Cover.THREE_QUARTERS -> 5
        else -> 0
    }
}

/** Server-authored origins, central axes and face-sharing axis-aligned cubes. */
class Placement(val spec: Area, centers: List<Point3>, val direction: Point3? = null) {
    val origins = buildList { addAll(centers) }
    init {
        require(origins.isNotEmpty())
        when (spec) {
            is Area.MultipleSpheres -> require(origins.size == spec.centers && origins.distinct().size == origins.size)
            is Area.AdjoiningCubes -> checkCubes(spec)
            is Area.Line, is Area.Cone -> {
                val axis = requireNotNull(direction)
                require(origins.size == 1 && axis.dot(axis) > 0)
            }
            else -> require(origins.size == 1)
        }
    }

    private fun checkCubes(spec: Area.AdjoiningCubes) {
        require(origins.size in 1..spec.maximum && origins.distinct().size == origins.size)
        val connected = mutableSetOf(origins.first())
        while (connected.size < origins.size) {
            val next = origins.firstOrNull { p ->
                p !in connected && connected.any { q -> adjacent(p - q, spec.edge.value.toDouble()) }
            }
            connected.add(requireNotNull(next))
        }
    }

    private fun adjacent(p: Point3, edge: Double): Boolean {
        val offsets = listOf(abs(p.x), abs(p.y), abs(p.z)).sorted()
        return offsets == listOf(0.0, 0.0, edge)
    }

    /** Membership of one point, not a creature-volume or a damage trigger. */
    fun contains(point: Point3, pathClear: (Point3, Point3) -> Boolean): Boolean =
        origins.any { center -> inShape(point - center) && pathClear(center, point) }

    private fun inShape(p: Point3): Boolean = when (spec) {
        is Area.Sphere -> inSphere(p, spec.radius)
        is Area.MultipleSpheres -> inSphere(p, spec.radius)
        is Area.Cube -> inCube(p, spec.edge)
        is Area.AdjoiningCubes -> inCube(p, spec.edge)
        is Area.Cylinder -> inCylinder(p, spec)
        is Area.MovingCylinder -> inCylinder(p, spec.shape)
        else -> directional(p, spec)
    }

    private fun directional(p: Point3, spec: Area): Boolean = when (spec) {
        is Area.Cone -> projected(p, spec.length) { offset -> offset / 2 }
        is Area.Line -> projected(p, spec.length) { spec.width.value / 2.0 }
        else -> error("This template requires a specific placement or trigger")
    }

    private fun projected(p: Point3, length: Feet, radius: (Double) -> Double): Boolean {
        val axis = requireNotNull(direction)
        val t = axis.dot(p) / sqrt(axis.dot(axis))
        val r = radius(t)
        return t > 0 && t <= length.value && p.dot(p) - t * t <= r * r
    }

    private fun inCube(p: Point3, edge: Feet) = maxOf(abs(p.x), abs(p.y), abs(p.z)) <= edge.value / 2.0
    private fun inSphere(p: Point3, radius: Feet) = p.dot(p) <= radius.value.toDouble() * radius.value
    private fun inCylinder(p: Point3, shape: Area.Cylinder) =
        p.z in 0.0..shape.height.value.toDouble() && inSphere(p.copy(z = 0.0), shape.radius)
}
