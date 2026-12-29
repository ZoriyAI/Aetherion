package ai.aetherion.domain

/** SRD 5.2.1 p6, Ability Modifiers table. Catalog placeholders are not executable ability scores. */
fun AbilityScore.modifier(): Int {
    require(value in 1..30)
    return Math.floorDiv(value - 10, 2)
}

/** SRD 5.2.1 p7, Proficiency Bonus table. Monster proficiency instead follows Challenge Rating. */
fun CharacterLevel.proficiencyBonus(): Int = 2 + (value - 1) / 4

/**
 * Unmodified d20 contributions for one selected ability, before dice or situational effects.
 * The caller supplies proficiency from the character's level or the monster's CR (SRD 5.2.1 pp7, 256).
 * Training is checked by the action. Damage and healing use [modifier] alone when their rule requires it.
 */
class AbilityRoll(val modifier: Int, proficiencyBonus: Int) {
    init {
        require(modifier in -5..10)
        require(proficiencyBonus in 2..9)
    }

    val trainedBonus = Math.addExact(modifier, proficiencyBonus)

    /** Used only for effects imposing an ability-based save, such as spells and Topple. */
    val saveDc: DifficultyClass get() = DifficultyClass(8 + trainedBonus)

    /** Basic training contributes once. Expertise and half proficiency use their own skill rules. */
    fun bonus(proficient: Boolean): Int = if (proficient) trainedBonus else modifier
}
