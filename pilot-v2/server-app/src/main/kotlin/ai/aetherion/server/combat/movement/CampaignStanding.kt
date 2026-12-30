package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.canStand
import ai.aetherion.rules.stand
import ai.aetherion.rules.standingCost

internal fun CampaignBattleFrame.standingCost(speed: Double): Double = state.standingCost(order.current, speed)

internal fun CampaignBattleFrame.canStand(speed: Double): Boolean = state.canStand(order.current, speed)

/** Both encounter adapters execute the same rule, without replay-specific mechanics. */
internal fun CampaignBattleFrame.stand(combat: CombatEngine, speed: Double): CampaignBattleFrame {
    val actor = order.current
    val trigger = Trigger(actor, actor, TurnId("battle-${order.round}-${order.index}"))
    return copy(state = combat.stand(state, trigger, speed))
}
