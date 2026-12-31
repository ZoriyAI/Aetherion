package ai.aetherion.rules

import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3

/** Exact comparisons on the decimal coordinates exposed by a saved world. Subtract only after conversion. */
internal class AreaOffset(point: Point3, center: Point3 = Point3(0.0, 0.0, 0.0)) {
    private val x = point.x.toBigDecimal() - center.x.toBigDecimal()
    private val y = point.y.toBigDecimal() - center.y.toBigDecimal()
    private val z = point.z.toBigDecimal() - center.z.toBigDecimal()
    private val horizontal = x * x + y * y
    private val squared = horizontal + z * z

    fun requireAxis() = apply { require(squared.signum() > 0) }

    fun isOrigin() = squared.signum() == 0

    fun sharesFace(edge: Feet): Boolean {
        val offsets = listOf(x.abs(), y.abs(), z.abs()).sorted()
        return offsets[1].signum() == 0 && offsets[2].compareTo(edge.value.toBigDecimal()) == 0
    }

    private fun compareToFace(edge: Feet): Int {
        val diameter = maxOf(x.abs(), y.abs(), z.abs()) * 2.toBigDecimal()
        return diameter.compareTo(edge.value.toBigDecimal())
    }

    fun inCube(edge: Feet) = compareToFace(edge) <= 0

    fun onCubeFace(edge: Feet) = compareToFace(edge) == 0

    fun atLeastAsFarAs(other: AreaOffset) = squared >= other.squared

    fun inSphere(radius: Double) = withinBudget(radius, 1)

    fun withinBudget(remaining: Double, multiplier: Int) = squared * multiplier.toBigDecimal().pow(2) <= remaining.toBigDecimal().pow(2)

    fun inCylinder(radius: Feet, height: Feet) =
        z.signum() >= 0 && z <= height.value.toBigDecimal() && horizontal <= radius.value.toBigDecimal().pow(2)

    /**
     * The creator's origin choice belongs to Placement. A line has constant width, a cone's width
     * equals its axial distance. Multiplying by the squared axis length avoids division and roots.
     */
    fun along(axis: AreaOffset, length: Feet, lineWidth: Feet? = null): Boolean {
        val projection = x * axis.x + y * axis.y + z * axis.z
        if (projection.signum() < 0) return false
        val forward = projection * projection
        if (forward > length.value.toBigDecimal().pow(2) * axis.squared) return false
        val transverse = squared * axis.squared - forward
        val widthSquared = lineWidth?.let { it.value.toBigDecimal().pow(2) * axis.squared } ?: forward
        return 4.toBigDecimal() * transverse <= widthSquared
    }
}
