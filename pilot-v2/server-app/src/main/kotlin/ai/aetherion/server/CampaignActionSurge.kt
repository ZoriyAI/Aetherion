package ai.aetherion.server

import ai.aetherion.rules.ActionSurge
import ai.aetherion.rules.Pool
import ai.aetherion.rules.hasSurgeAction

internal val CharacterSheet.surge: ActionSurge?
    get() = if (basis == ClassBasis.FIGHTER && level.value >= 2) ActionSurge(level) else null

internal fun CampaignBattleFrame.canSurge(sheet: CharacterSheet): Boolean {
    if (truce || deathSaveDue || passage != null || order.current != sheet.hero || next != sheet.hero) return false
    return sheet.surge?.canUse(state, sheet.hero) == true
}

internal fun CampaignBattleFrame.actionSurge(sheet: CharacterSheet): CampaignBattleFrame {
    require(canSurge(sheet))
    val activated = requireNotNull(sheet.surge).use(state, sheet.hero)
    return copy(state = activated, hit = null, damage = null, healed = null, spellSave = null)
}

internal fun CampaignBattleFrame.surgeView(choices: List<String>): Map<String, Boolean> =
    if (BattleOrder.DISENGAGE.name in choices && state.hasSurgeAction(order.current)) mapOf("surgeAction" to true) else emptyMap()

/** Historical saves omit unspent class features. Expose their stock without rewriting the saved runtime. */
internal fun ActorRuntimeState.withFighterCounters(sheet: CharacterSheet): ActorRuntimeState {
    val result = withWindCounter(sheet)
    val feature = sheet.surge ?: return result
    val stock = result.resources.singleOrNull { it.pool == Pool.ACTION_SURGE }
        ?: RuntimePool(Pool.ACTION_SURGE, feature.maximum, feature.maximum)
    // A lazy first spend must not move the Second Wind and Action Surge indicators on screen.
    return result.copy(resources = result.resources.filterNot { it.pool == Pool.ACTION_SURGE } + stock)
}
