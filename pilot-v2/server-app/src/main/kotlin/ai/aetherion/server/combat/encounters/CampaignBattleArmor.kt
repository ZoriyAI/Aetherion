package ai.aetherion.server

import ai.aetherion.domain.ModifierId
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.withModifier

/** Armor without training disadvantages STR-based unarmed attacks and DEX initiative. */
internal object CampaignBattleArmor {
    private val penalty = ModifierId("campaign-untrained-armor")

    fun apply(state: CombatState, sheet: CharacterSheet): CombatState {
        if (!sheet.armorProfile.untrainedArmor) return state
        val hero = state.fighters.getValue(sheet.hero)
        return state.copy(
            fighters =
            state.fighters + (sheet.hero to hero.withModifier(penalty, Modifier.Disadvantage)),
        )
    }

    fun clear(state: CombatState, sheet: CharacterSheet): CombatState {
        val hero = state.fighters.getValue(sheet.hero)
        return state.copy(fighters = state.fighters + (sheet.hero to hero.withModifier(penalty, null)))
    }

    fun speed(sheet: CharacterSheet, base: Int): Int = (base - sheet.armorProfile.speedReduction.value).coerceAtLeast(0)
}
