package ai.aetherion.server

import ai.aetherion.domain.SpellCircle

/** Journal-compatible choices share one circle mapping with canonical public keys. */
internal val fontBattleOrders = BattleOrder.entries.filter { it.fontCircle != null }.toSet()

/**
 * Shared party/duel adapter for the Bard's explicit slot choice. [ai.aetherion.rules.BardicInspiration]
 * owns level, capacity, disability and slot payment; this adapter owns the active hero and interruption boundary.
 * No action, spell cast, roll or time passes, so every unrelated frame field survives the exchange.
 */
internal fun CampaignBattleFrame.fontOrders(sheet: CharacterSheet): List<String> {
    if (truce ||
        deathSaveDue ||
        passage != null ||
        waitingForCombatChoice() ||
        order.current != sheet.hero ||
        next != sheet.hero
    ) {
        return emptyList()
    }
    val circles = sheet.bardic?.recoverySlots(state.fighters.getValue(sheet.hero)).orEmpty().map { it.value }.toSet()
    return fontBattleOrders.filter { it.fontCircle in circles }.map { it.key }
}

/** Validates the same offered key immediately before delegating the sole resource mutation to core rules. */
internal fun CampaignBattleFrame.recoverBattleFont(sheet: CharacterSheet, key: String): CampaignBattleFrame {
    require(key in fontOrders(sheet))
    val circle = requireNotNull(BattleOrder.fromKey(key).fontCircle)
    return copy(state = requireNotNull(sheet.bardic).recoverWithSlot(state, sheet.hero, SpellCircle(circle)))
}

/** Font is a player resource decision, excluded from model suggestions and automatic resident tactics. */
internal fun String.isFontOrder(): Boolean = startsWith("FONT_OF_INSPIRATION:")
