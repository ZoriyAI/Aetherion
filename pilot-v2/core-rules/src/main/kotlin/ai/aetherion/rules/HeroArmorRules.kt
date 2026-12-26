package ai.aetherion.rules

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Feet

data class HeroArmorProfile(
    val armorClass: ArmorClass,
    val untrainedArmor: Boolean,
    val stealthDisadvantage: Boolean,
    val canCastSpells: Boolean,
    val speedReduction: Feet,
) {
    fun disadvantage(ability: CheckAbility, skill: Skill? = null): Boolean =
        (untrainedArmor && ability in setOf(CheckAbility.STR, CheckAbility.DEX)) ||
            (stealthDisadvantage && ability == CheckAbility.DEX && skill == Skill.STEALTH)
}

object HeroArmorRules {
    fun resolve(
        scores: AbilityScores,
        armor: HeroArmor?,
        shield: Boolean,
        training: Set<HeroArmorCategory>,
        defense: CharacterSheetDefense,
    ): HeroArmorProfile {
        require(armor != HeroArmor.SHIELD)
        require(defense == CharacterSheetDefense.STANDARD || armor == null)
        require(defense != CharacterSheetDefense.MONK || !shield)
        val dexterity = modifier(scores, CheckAbility.DEX)
        val base = armor?.let { armored(it, dexterity) } ?: unarmored(scores, dexterity, defense)
        val shieldBonus = if (shield && HeroArmorCategory.SHIELD in training) HeroArmor.SHIELD.baseAc else 0
        val untrained = armor != null && armor.category !in training
        return HeroArmorProfile(
            ArmorClass(base + shieldBonus),
            untrained,
            armor?.stealthDisadvantage == true,
            !untrained,
            speedReduction(armor, scores),
        )
    }

    private fun speedReduction(armor: HeroArmor?, scores: AbilityScores): Feet {
        val requiredStrength = armor?.strength ?: return Feet(0)
        return Feet(if (scores.strength.value < requiredStrength) 10 else 0)
    }

    private fun armored(armor: HeroArmor, dexterity: Int): Int = armor.baseAc + when (armor.category) {
        HeroArmorCategory.LIGHT -> dexterity
        HeroArmorCategory.MEDIUM -> minOf(2, dexterity)
        HeroArmorCategory.HEAVY -> 0
        HeroArmorCategory.SHIELD -> error("A shield is not body armor")
    }

    private fun unarmored(scores: AbilityScores, dexterity: Int, defense: CharacterSheetDefense): Int = 10 + dexterity + when (defense) {
        CharacterSheetDefense.STANDARD -> 0
        CharacterSheetDefense.BARBARIAN -> modifier(scores, CheckAbility.CON)
        CharacterSheetDefense.MONK -> modifier(scores, CheckAbility.WIS)
    }

    private fun modifier(scores: AbilityScores, ability: CheckAbility): Int {
        val score = ability.score(scores).value
        require(score in 1..30)
        return Math.floorDiv(score - 10, 2)
    }
}
