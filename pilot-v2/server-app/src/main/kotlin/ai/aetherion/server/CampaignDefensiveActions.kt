package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.dash
import ai.aetherion.rules.dodge
import ai.aetherion.rules.isDodging
import ai.aetherion.rules.jumpMultiplier
import ai.aetherion.rules.walkingSpeed

/** Shared by the duel and the party. Call only in an ordinary turn with an available action. */
internal fun CampaignBattleFrame.defensiveOrders(baseSpeed: Double): List<BattleOrder> =
    if (state.walkingSpeed(order.current, baseSpeed) > 0.0) listOf(BattleOrder.DASH, BattleOrder.DODGE) else emptyList()

internal fun CampaignBattleFrame.defend(combat: CombatEngine, action: BattleOrder, baseSpeed: Double): CampaignBattleFrame {
    val trigger = Trigger(order.current, order.current, TurnId("battle-${order.round}-${order.index}"))
    val after = when (action) {
        BattleOrder.DASH -> combat.dash(state, trigger, baseSpeed)
        BattleOrder.DODGE -> combat.dodge(state, trigger, baseSpeed)
        else -> error("Expected Dash or Dodge")
    }
    return copy(state = after, hit = null, damage = null, healed = null, spellSave = null)
}

internal fun CampaignBattleFrame.defenseView(legal: List<String>, ended: Boolean, hero: Boolean): Map<String, Any> = buildMap {
    if (ended) return@buildMap
    if (BattleOrder.END_TURN.name in legal) put("movementLeft", state.fighters.getValue(order.current).movementLeft)
    if (hero && BattleOrder.END_TURN.name in legal) {
        if (flurryOwner == order.current) put("flurryRemaining", 1)
        if (order.current in disengaged) put("disengaged", true)
        if (state.jumpMultiplier(order.current) == 2) put("jumpDoubled", true)
    }
    val dodging = order.entries.filter { state.isDodging(it.actor) }.map { it.actor.raw }
    if (dodging.isNotEmpty()) put("dodging", dodging)
}
