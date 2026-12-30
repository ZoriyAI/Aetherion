package ai.aetherion.server

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.rules.ExtraAttack

/**
 * Maps verified class identity to the shared Attack-action payment; fiction and labels never grant attacks.
 * Null sheets are NPCs. Non-martial classes retain one attack, including at character level 5.
 * Both campaign combat adapters and Monk action strikes use [ExtraAttack], whose state is replay-derived.
 */
internal fun CharacterSheet?.attackAction(): ExtraAttack = ExtraAttack(
    if (this != null && basis in extraAttackClasses) level else CharacterLevel(1),
)

private val extraAttackClasses = setOf(ClassBasis.BARBARIAN, ClassBasis.FIGHTER, ClassBasis.MONK, ClassBasis.PALADIN, ClassBasis.RANGER)
