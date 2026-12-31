package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.allowsWillingDirection
import ai.aetherion.rules.awaitingResistance
import ai.aetherion.rules.gridStepCost

/** Public compass keys describe one square. Only the server computes the endpoint. */
internal data class GridDirection(val dx: Int, val dy: Int, val ru: String, val en: String) {
    fun from(point: Point3) = point.copy(x = point.x + 5 * dx, y = point.y + 5 * dy)
}

internal val gridDirections = mapOf(
    BattleOrder.STEP_N.name to GridDirection(0, -1, "север", "north"),
    BattleOrder.STEP_NE.name to GridDirection(1, -1, "северо-восток", "northeast"),
    BattleOrder.STEP_E.name to GridDirection(1, 0, "восток", "east"),
    BattleOrder.STEP_SE.name to GridDirection(1, 1, "юго-восток", "southeast"),
    BattleOrder.STEP_S.name to GridDirection(0, 1, "юг", "south"),
    BattleOrder.STEP_SW.name to GridDirection(-1, 1, "юго-запад", "southwest"),
    BattleOrder.STEP_W.name to GridDirection(-1, 0, "запад", "west"),
    BattleOrder.STEP_NW.name to GridDirection(-1, -1, "северо-запад", "northwest"),
)

internal val gridOrderKeys: Set<String> = gridDirections.keys
internal val gridOrders = gridOrderKeys.map(BattleOrder::valueOf).toSet()

internal fun gridStepPhrase(key: String?, language: RuleLanguage) = gridDirections[key]?.let {
    when (language) {
        RuleLanguage.RU -> "шагнуть на ${it.ru}"
        RuleLanguage.EN -> "step ${it.en}"
    }
}

/** Open-floor endpoints only. The same mapping is recomputed on acceptance and replay. */
internal fun CampaignBattleFrame.gridDestinations(): Map<String, Point3> {
    if (!gridMobile(this) || state.awaitingResistance) return emptyMap()
    val actor = order.current
    val from = state.fighters.getValue(actor).point
    val occupied = state.fighters.values.map { it.point }.toSet()
    return gridDirections.mapValues { (_, dir) ->
        dir.from(from)
    }.filterValues { it !in occupied && state.allowsWillingDirection(actor, from, it) }
}

/** A preview never rolls, consumes a reaction or reveals a private attack profile. */
internal fun CampaignBattleFrame.gridStepView(
    legal: List<String>,
    options: List<MeleeOption>,
    actorKey: (ActorId) -> String,
): Map<String, Any> {
    val keys = legal.filter { it in gridOrderKeys }
    if (keys.isEmpty()) return emptyMap()
    val destinations = gridDestinations()
    val actor = order.current
    val unit = state.fighters.getValue(actor)
    val candidates = if (actor in disengaged) emptyList() else options
    val steps = keys.map { key ->
        val to = destinations.getValue(key)
        val reactors = candidates.filter { it.offersReaction(state, actor, to) }.map { actorKey(it.reactor) }
        mapOf("order" to key, "cost" to unit.gridStepCost(false).value, "reactors" to reactors)
    }
    val other = state.fighters.keys.singleOrNull { it != actor }
    return buildMap {
        put("stepOptions", steps)
        if (other != null && actorKey(other) == "npc") {
            val delta = state.fighters.getValue(other).point - unit.point
            put("duelOffset", mapOf("x" to delta.x.toInt(), "y" to delta.y.toInt()))
        }
    }
}
