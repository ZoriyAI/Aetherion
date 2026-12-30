package ai.aetherion.server

import ai.aetherion.domain.EntityId
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.gridStepCost

/** Referee-supplied directed borders. The exit, including its pre-step observers, belongs to that border. */
@JvmRecord
internal data class WalkLink(val key: String, val from: Cell, val step: RouteCell) {
    init {
        EntityId(key)
        require(grid.feet(from.point(), step.cell.point()) == 5.0)
    }
}

private val grid = DistanceMetric.TACTICAL_GRID_5FT

@JvmRecord
internal data class WalkMap(val goal: Cell, val links: List<WalkLink>) {
    fun resolve(template: RouteRecord): RouteRecord {
        require(template.route.isEmpty() && template.kind == TravelKind.WALK && template.grantedFeet == null)
        val mover = template.roster.single { it.key == template.mover }
        require(goal != mover.cell)
        val unit = mover.fighter()
        val edges = links.map { Arc(it.key, it.from, it.step.cell, it.step) }
        val cells = edges.flatMap { listOf(it.from, it.to) }.toSet()
        val paths = DirectedPaths(cells, edges)
        val best = paths.best(mover.cell, goal, { grid.feet(it.point(), goal.point()).toBigDecimal() }) { cost, step ->
            cost + unit.gridStepCost(step.difficult).value.toBigDecimal()
        }
        return template.copy(route = requireNotNull(best) { "Unreachable destination" })
    }
}

@JvmRecord
internal data class MappedTable(val id: String, val seats: List<PhoneSeat>, val passage: RouteRecord, val navigation: WalkMap)

internal fun readPhoneTable(text: String): PhoneTable {
    if (!trialJson.readTree(text).has("navigation")) return trialJson.readValue(text, PhoneTable::class.java)
    val input = trialJson.readValue(text, MappedTable::class.java)
    return PhoneTable(input.id, input.seats, input.navigation.resolve(input.passage))
}
