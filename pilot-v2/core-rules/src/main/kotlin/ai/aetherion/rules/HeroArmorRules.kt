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
        table: HeroArmorTable,
    ): HeroArmorProfile {
        require(armor != HeroArmor.SHIELD)
        require(defense == CharacterSheetDefense.STANDARD || armor == null)
        require(defense != CharacterSheetDefense.MONK || !shield)
        val dexterity = modifier(scores, CheckAbility.DEX)
        val equipment = armor?.let { table[it] }
        val base = equipment?.let { armored(it, dexterity) } ?: unarmored(scores, dexterity, defense)
        val shieldBonus = if (shield && HeroArmorCategory.SHIELD in training) table[HeroArmor.SHIELD].baseAc.value else 0
        val untrained = armor != null && armor.category !in training
        return HeroArmorProfile(
            ArmorClass(base + shieldBonus),
            untrained,
            equipment?.stealthDisadvantage == true,
            !untrained,
            speedReduction(equipment, scores),
        )
    }

    private fun speedReduction(armor: HeroArmorEntry?, scores: AbilityScores): Feet {
        val requiredStrength = armor?.strengthMinimum?.value ?: return Feet(0)
        return Feet(if (scores.strength.value < requiredStrength) 10 else 0)
    }

    private fun armored(armor: HeroArmorEntry, dexterity: Int): Int {
        val modifier = when {
            !armor.addsDexModifier -> 0
            armor.dexModifierCap != null -> minOf(armor.dexModifierCap.value, dexterity)
            else -> dexterity
        }
        return armor.baseAc.value + modifier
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
