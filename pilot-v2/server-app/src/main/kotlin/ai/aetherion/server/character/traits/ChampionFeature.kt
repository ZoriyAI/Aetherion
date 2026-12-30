package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.FighterChampion
import ai.aetherion.rules.Skill

/**
 * Derives [FighterChampion] eligibility from the validated [CharacterSheet], not world aliases or player-supplied flags.
 * The runtime adapter rebuilds this capability for combat; legacy receipts without a subclass leave it absent.
 */
internal val CharacterSheet.champion: Boolean
    get() = basis == ClassBasis.FIGHTER && level.value >= 3 && subclass == HeroSubclass.CHAMPION

/** Supplies only the exact Strength/Athletics benefit to the existing [rollCheck] advantage pipeline; samples no dice. */
internal fun CharacterSheet.championCheckModifiers(skill: Skill, ability: CheckAbility) =
    FighterChampion.checkModifiers(champion, skill, ability)
