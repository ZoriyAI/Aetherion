package ai.aetherion.domain

/** SRD 5.2.1 p6, Ability Modifiers table. Catalog placeholders are not executable ability scores. */
fun AbilityScore.modifier(): Int {
    require(value in 1..30)
    return Math.floorDiv(value - 10, 2)
}

/** SRD 5.2.1 p7, Proficiency Bonus table. Monster proficiency instead follows Challenge Rating. */
fun CharacterLevel.proficiencyBonus(): Int = 2 + (value - 1) / 4
