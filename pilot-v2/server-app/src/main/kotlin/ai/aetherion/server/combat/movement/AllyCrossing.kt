package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.allowsWillingDirection
import ai.aetherion.rules.awaitingResistance
import ai.aetherion.rules.gridStepCost

/** A single voluntary move with two charged legs. The intermediate square is never a chosen endpoint. */
internal data class AllyCrossing(val via: ActorId, val middle: Point3, val end: Point3, val cost: Int) {
    fun preview(frame: CampaignBattleFrame, options: List<MeleeOption>, key: String): Map<String, Any> {
        val actor = frame.order.current
        val possible = if (actor in frame.disengaged) emptyList() else options
        val entering = possible.filter { it.offersReaction(frame.state, actor, middle) }
        val leaving = possible.filter { it.offersReaction(frame.state, actor, end, middle) }
        val reactors = (entering + leaving).map { it.reactor.raw }.distinct()
        return mapOf("order" to key, "via" to via.raw, "cost" to cost, "reactors" to reactors)
    }
}

private data class CrossingDirections(val first: GridDirection, val second: GridDirection)

private val crossingDirections = buildMap {
    for ((first, a) in gridDirections) {
        for ((second, b) in gridDirections) {
            if (a.dx != -b.dx || a.dy != -b.dy) {
                put("CROSS_${first.removePrefix("STEP_")}_${second.removePrefix("STEP_")}", CrossingDirections(a, b))
            }
        }
    }
}

private val crossingsByEntry = crossingDirections.entries.groupBy { it.value.first }
internal val crossingKeys: Set<String> = crossingDirections.keys
internal val partyGridKeys = gridOrderKeys + crossingKeys

internal fun partyMovePhrase(key: String, language: RuleLanguage) = gridStepPhrase(key, language) ?: crossingPhrase(key, language)

private fun crossingPhrase(key: String, language: RuleLanguage) = crossingDirections[key]?.let {
    when (language) {
        RuleLanguage.RU -> "пройти через клетку союзника на ${it.first.ru}, затем на ${it.second.ru}"
        RuleLanguage.EN -> "move ${it.first.en} through an ally’s space, then ${it.second.en}"
    }
}

private fun CampaignBattleFrame.canCross(allies: Set<ActorId>) =
    order.current in allies && gridMobile(this) && !state.awaitingResistance && allies.size > 1

/** Only named allies may be transited here. Mixed occupancy is not treated as a friendly square. */
internal fun CampaignBattleFrame.crossings(allies: Set<ActorId>): Map<String, AllyCrossing> {
    val actor = order.current
    if (!canCross(allies)) return emptyMap()
    val unit = state.fighters.getValue(actor)
    val cost = 2 * unit.gridStepCost(false).value
    if (cost > unit.movementLeft) return emptyMap()
    return CrossingBoard(this, allies).routes(unit.point, cost)
}

private class CrossingBoard(private val frame: CampaignBattleFrame, private val allies: Set<ActorId>) {
    private val occupied = frame.state.fighters.keys.groupBy { frame.state.fighters.getValue(it).point }

    private fun allowed(from: Point3, to: Point3) = frame.state.allowsWillingDirection(frame.order.current, from, to)

    private fun allyBetween(origin: Point3, middle: Point3) =
        occupied[middle]?.singleOrNull()?.takeIf { it in allies && allowed(origin, middle) }

    fun routes(origin: Point3, cost: Int): Map<String, AllyCrossing> = buildMap {
        for ((entry, exits) in crossingsByEntry) {
            val middle = entry.from(origin)
            val via = allyBetween(origin, middle) ?: continue
            for ((key, directions) in exits) {
                val end = directions.second.from(middle)
                if (end !in occupied && allowed(middle, end)) put(key, AllyCrossing(via, middle, end, cost))
            }
        }
    }
}

internal fun PartyResult.crossingView(): Map<String, Any> {
    val keys = legal.filter { it in crossingKeys }
    if (keys.isEmpty()) return emptyMap()
    val routes = frame.crossings(actors.keys.map(::ActorId).toSet())
    return mapOf("crossOptions" to keys.map { routes.getValue(it).preview(frame, stepOptions, it) })
}
