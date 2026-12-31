package ai.aetherion.rules

import ai.aetherion.domain.Cover
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellAreaSpec as Area

data class Flight(val flying: Boolean, val hover: Boolean, val speed: Feet) {
    fun falls(prone: Boolean, incapacitated: Boolean = false) = flying && !hover && (prone || incapacitated || speed.value == 0)
}

data class SightLine(
    val cover: Cover,
    val obscured: Boolean,
    val attackerDetectsInvisible: Boolean = false,
    val defenderDetectsInvisible: Boolean = false,
) {
    val directPath get() = cover != Cover.TOTAL
    val visible get() = directPath && !obscured
    val defenseBonus get() = when (cover) {
        Cover.HALF -> 2
        Cover.THREE_QUARTERS -> 5
        else -> 0
    }
}

/** SRD 5.2.1 pp. 179, 184. A cube's origin lies on a face. Its center only locates its volume. */
class Placement @JvmOverloads constructor(
    val spec: Area,
    centers: List<Point3>,
    val direction: Point3? = null,
    private val includeOrigin: Boolean = false,
    private val cubeOrigin: Point3? = null,
) {
    private val centers = buildList { addAll(centers) }
    val origins = cubeOrigin?.let { listOf(it) } ?: this.centers
    private val axis = when (spec) {
        is Area.Line, is Area.Cone -> AreaOffset(requireNotNull(direction)).requireAxis()
        else -> null
    }
    init {
        require(this.centers.isNotEmpty())
        require(!includeOrigin || axis != null || spec is Area.Cube)
        require((spec is Area.Cube) == (cubeOrigin != null))
        when (spec) {
            is Area.Cube -> require(AreaOffset(requireNotNull(cubeOrigin), this.centers.single()).onCubeFace(spec.edge))
            is Area.MultipleSpheres -> require(origins.size == spec.centers && origins.distinct().size == origins.size)
            is Area.AdjoiningCubes -> checkCubes(spec)
            else -> require(origins.size == 1)
        }
    }

    private fun checkCubes(spec: Area.AdjoiningCubes) {
        require(origins.size in 1..spec.maximum && origins.distinct().size == origins.size)
        val connected = mutableSetOf(origins.first())
        while (connected.size < origins.size) {
            val next = origins.firstOrNull { p ->
                p !in connected && connected.any { q -> AreaOffset(p, q).sharesFace(spec.edge) }
            }
            connected.add(requireNotNull(next))
        }
    }

    /** Membership of one point, not a creature-volume or a damage trigger. */
    fun contains(point: Point3, pathClear: (Point3, Point3) -> Boolean): Boolean = centers.any { center ->
        val start = cubeOrigin ?: center
        val offset = AreaOffset(point, center)
        val atOrigin = when {
            cubeOrigin != null -> AreaOffset(point, start).isOrigin()
            axis != null -> offset.isOrigin()
            else -> false
        }
        (includeOrigin || !atOrigin) && inShape(offset) && pathClear(start, point)
    }

    private fun inShape(p: AreaOffset): Boolean = when (spec) {
        is Area.Cube -> p.inCube(spec.edge)
        is Area.AdjoiningCubes -> p.inCube(spec.edge)
        is Area.Cylinder -> p.inCylinder(spec.radius, spec.height)
        is Area.MovingCylinder -> p.inCylinder(spec.shape.radius, spec.shape.height)
        is Area.Cone -> p.along(requireNotNull(axis), spec.length)
        is Area.Line -> p.along(requireNotNull(axis), spec.length, spec.width)
        else -> p.inSphere(radialRadius(spec))
    }

    private fun radialRadius(area: Area): Double = when (area) {
        is Area.Sphere -> area.radius.value.toDouble()
        is Area.MultipleSpheres -> area.radius.value.toDouble()
        is Area.Emanation -> area.radius.value.toDouble()
        is Area.RollingSphere -> area.diameter.value / 2.0
        is Area.CloudAndStrike -> area.strikeRadius.value.toDouble()
        else -> error("This template requires a specific placement or trigger")
    }
}

/** Voluntary movement only. Crawling costs one additional foot even on difficult terrain. */
internal fun Combatant.move(op: Effect.MoveActor, state: CombatState): Combatant {
    require(state.allowsWillingDirection(actor.id, point, op.destination)) { "Willing approach to a source of fear" }
    val metric = state.metric
    require(!immobile)
    val multiplier = walkingMultiplier(op.difficult)
    require(metric.canSpend(point, op.destination, movementLeft, multiplier))
    val cost = metric.feet(point, op.destination) * multiplier
    return copy(point = op.destination, movementLeft = (movementLeft - cost).coerceAtLeast(0.0))
}

private val immobilizing =
    setOf(Condition.RESTRAINED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)

internal val Combatant.immobile get() = actor.hp.value == 0 || affectedByGrapple || conditions.any { it in immobilizing }

/** The planner quotes the same five-foot step the movement engine will charge. */
fun Combatant.gridStepCost(difficult: Boolean): Feet = Feet(5 * walkingMultiplier(difficult))

/** Affordability of one five-foot step. Direction and occupancy are checked separately. */
fun Combatant.canPayGridStep(difficult: Boolean): Boolean = !immobile && movementLeft >= gridStepCost(difficult).value

private fun Combatant.walkingMultiplier(difficult: Boolean): Int =
    1 + (if (difficult) 1 else 0) + (if (Condition.PRONE in conditions) 1 else 0)
