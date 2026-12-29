package ai.aetherion.rules

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.modifier

/** Derived armor consequences for verified equipment and training; this snapshot does not establish item ownership. */
data class HeroArmorProfile(
    val armorClass: ArmorClass,
    val untrainedArmor: Boolean,
    val stealthDisadvantage: Boolean,
    val canCastSpells: Boolean,
    val speedReduction: Feet,
) {
    /** Keeps untrained STR/DEX penalties distinct from the narrower trained-armor Dexterity/Stealth penalty. */
    fun disadvantage(ability: CheckAbility, skill: Skill? = null): Boolean =
        (untrainedArmor && ability in setOf(CheckAbility.STR, CheckAbility.DEX)) ||
            (stealthDisadvantage && ability == CheckAbility.DEX && skill == Skill.STEALTH)
}

/** Pure armor policy using reviewed [HeroArmorTable] entries and the domain's ability modifiers; no dice are sampled. */
object HeroArmorRules {
    /**
     * Resolves one admitted armor/shield combination; callers supply ownership and training facts.
     * Rejects incompatible unarmored-defense inputs before producing AC, casting and penalty information.
     */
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
        val dexterity = scores.dexterity.modifier()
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
        CharacterSheetDefense.BARBARIAN -> scores.constitution.modifier()
        CharacterSheetDefense.MONK -> scores.wisdom.modifier()
    }
}
