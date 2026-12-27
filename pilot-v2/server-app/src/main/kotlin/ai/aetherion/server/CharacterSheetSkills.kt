package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.HeroArmorProfile
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.RequiredSense
import ai.aetherion.rules.Skill

/** Uses the established skill snapshot; the caller must apply the returned situational modifiers to the test. */
internal class CharacterSheetSkills(
    internal val delegate: HeroSkills,
    private val order: CharacterSheetOrder,
    private val wisdom: Int,
    private val armor: HeroArmorProfile,
) {
    fun bonus(skill: Skill, ability: CheckAbility = skill.usual): Int =
        delegate.bonus(skill, ability) + order.skillBonus(skill, ability, wisdom)

    fun disadvantage(skill: Skill, ability: CheckAbility = skill.usual): Boolean = armor.disadvantage(ability, skill)

    fun modifiers(skill: Skill, ability: CheckAbility = skill.usual): List<Modifier> =
        if (disadvantage(skill, ability)) listOf(Modifier.Disadvantage) else emptyList()

    fun passivePerception(state: CombatState, sense: RequiredSense): Int? = delegate.passivePerception(state, sense)
}
