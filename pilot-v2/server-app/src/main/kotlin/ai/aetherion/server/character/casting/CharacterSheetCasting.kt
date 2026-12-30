package ai.aetherion.server

import ai.aetherion.domain.AbilityRoll
import ai.aetherion.domain.SpellClass
import ai.aetherion.rules.CheckAbility

/** Only the reviewed classes enter [CampaignCastingCatalog]. Cure Wounds has a separate admission path. */
internal fun ClassBasis.targetedTradition(): SpellClass? = spellList?.takeUnless {
    it == SpellClass.PALADIN || it == SpellClass.RANGER
}

/** Reject a drifted class list even if an external catalog begins advertising extra Cure Wounds options. */
internal fun SpellClass.canCastCure(): Boolean = when (this) {
    SpellClass.BARD, SpellClass.CLERIC, SpellClass.DRUID, SpellClass.PALADIN, SpellClass.RANGER -> true
    SpellClass.SORCERER, SpellClass.WARLOCK, SpellClass.WIZARD -> false
}

internal fun campaignCureTradition(basis: ClassBasis): SpellClass? = basis.spellList?.takeIf { it.canCastCure() }

/** Both targeted spells and prepared cures use the same class ability, including post-advancement changes. */
internal fun SpellClass.castingAbility(): CheckAbility = when (this) {
    SpellClass.BARD, SpellClass.PALADIN, SpellClass.SORCERER, SpellClass.WARLOCK -> CheckAbility.CHA
    SpellClass.CLERIC, SpellClass.DRUID, SpellClass.RANGER -> CheckAbility.WIS
    SpellClass.WIZARD -> CheckAbility.INT
}

/** Get numerical inputs only after validating the targeted spell separately through [CampaignCastingCatalog]. */
internal fun CharacterSheet.castingRoll(): AbilityRoll = roll(checkNotNull(basis.targetedTradition()).castingAbility())
