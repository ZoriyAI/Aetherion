package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Reception

/** Internal journal continuation. The caller verifies immediate predecessor identity before any live die. */
internal fun CampaignBattleFrame.influenceMind(
    sheet: CharacterSheet,
    terms: InfluenceTerms,
    target: ActorId,
    dice: DicePort,
): CampaignBattleFrame {
    requireMindTurn(sheet, terms)
    val failed = requireNotNull(state.test)
    require(failed.trigger.source == sheet.hero && failed.trigger.target == target)
    require(failed.trigger.turn == TurnId("battle-${order.round}-${order.index}"))
    val actor = state.fighters.getValue(sheet.hero)
    val result = requireNotNull(sheet.wind).tacticalMind(actor, failed, dice)
    val willing = when {
        !terms.ceasefire -> willing
        result.success -> willing + target
        else -> willing - target
    }
    return copy(
        state = state.copy(
            fighters = state.fighters + (sheet.hero to result.actor),
            test = failed.copy(total = result.total, success = result.success),
        ),
        willing = willing,
        hit = null,
        damage = null,
        healed = null,
        spellSave = null,
    )
}

private fun CampaignBattleFrame.requireMindTurn(sheet: CharacterSheet, terms: InfluenceTerms) {
    require(!truce && !deathSaveDue && passage == null)
    require(state.window == null && state.awaitingConcentration == null)
    require(next == sheet.hero && order.current == sheet.hero && terms.reception == Reception.HESITANT)
}
