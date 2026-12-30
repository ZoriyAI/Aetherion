package ai.aetherion.server

import ai.aetherion.rules.BonusMotion
import ai.aetherion.rules.BonusMovement

/** Resolve class grants from stable sheet facts; ordinary Action expenditure is independent. */
internal val CharacterSheet.bonusMovement: BonusMovement?
    get() = when (basis) {
        ClassBasis.ROGUE -> BonusMovement.rogue(level)
        ClassBasis.MONK -> BonusMovement.monk(level)
        else -> null
    }

internal fun CampaignBattleFrame.bonusMovementOrders(sheet: CharacterSheet, baseSpeed: Double): List<BattleOrder> {
    if (truce || deathSaveDue || passage != null || pendingSneak != null || order.current != sheet.hero || next != sheet.hero) {
        return emptyList()
    }
    return sheet.bonusMovement?.legal(state, sheet.hero, baseSpeed)?.map { BattleOrder.valueOf(it.name) } ?: emptyList()
}

internal fun CampaignBattleFrame.bonusMove(sheet: CharacterSheet, baseSpeed: Double, action: BattleOrder): CampaignBattleFrame {
    require(action in bonusMovementOrders(sheet, baseSpeed))
    val option = BonusMotion.valueOf(action.name)
    val after = requireNotNull(sheet.bonusMovement).use(state, sheet.hero, baseSpeed, option)
    return copy(
        state = after,
        disengaged = if (option.disengages) disengaged + sheet.hero else disengaged,
        hit = null,
        damage = null,
        healed = null,
        spellSave = null,
    )
}

internal val bonusMovementOrders = BonusMotion.entries.map { it.name }.toSet()
