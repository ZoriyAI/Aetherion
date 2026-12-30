package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger

/**
 * Resolves the current hero's pending save for both [CampaignBattleReducer] and [PartyTurns].
 * Their turn entry has already recorded the armor-adjusted base Speed through [ai.aetherion.rules.TurnOrder.startTurn].
 * [CombatEngine] reconciles vitality and tracked movement through [ai.aetherion.rules.walkingSpeed], including
 * immobility, Slow, Exhaustion and spent movement. Keep that result rather than resetting the allowance
 * or starting the turn again: a save neither renews resources nor advances initiative.
 */
internal fun CampaignBattleFrame.resolveDeathSave(combat: CombatEngine): CampaignBattleFrame {
    val actor = order.current
    val trigger = Trigger(actor, actor, TurnId("battle-${order.round}-${order.index}"))
    return copy(state = combat.apply(state, trigger, Effect.DeathSave(0)), deathSaveDue = false, hit = null, damage = null)
}
