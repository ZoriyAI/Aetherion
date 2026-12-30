package ai.aetherion.domain

enum class CreatureSize { TINY, SMALL, MEDIUM, LARGE, HUGE, GARGANTUAN }

enum class CreatureType {
    ABERRATION,
    BEAST,
    CELESTIAL,
    CONSTRUCT,
    DRAGON,
    ELEMENTAL,
    FEY,
    FIEND,
    GIANT,
    HUMANOID,
    MONSTROSITY,
    OOZE,
    PLANT,
    UNDEAD,
}

@JvmInline
value class AbilityScore(val value: Int) {
    init {
        require(value >= 0)
    }
}

@JvmInline
value class ExperiencePoints(val value: Long) {
    init {
        require(value >= 0)
    }
}

data class AbilityScores(
    val strength: AbilityScore,
    val dexterity: AbilityScore,
    val constitution: AbilityScore,
    val intelligence: AbilityScore,
    val wisdom: AbilityScore,
    val charisma: AbilityScore,
)

/** Source references only; prose never authorizes an action or computes mechanics. */
data class MonsterActionFact(val monster: BlueprintId, val ordinal: Int) {
    init {
        require(ordinal >= 0)
    }
}

/** A flight entry can be one alternative in a GM choice rather than an unconditional speed. */
enum class MovementChoice {
    CLIMB_OR_FLY,
}

data class MonsterFacts(
    val challengeRating: Double,
    val armorClass: ArmorClass,
    val hitPoints: HitPoints,
    val walk: Feet?,
    val swim: Feet?,
    val fly: Feet?,
    val climb: Feet? = null,
    val burrow: Feet? = null,
    val hover: Boolean? = null,
    val experience: ExperiencePoints? = null,
    val size: CreatureSize? = null,
    val creatureType: CreatureType? = null,
    val abilities: AbilityScores? = null,
    val actions: List<MonsterActionFact>? = null,
    val senses: List<String>? = null,
    val resistances: List<String>? = null,
    val immunities: List<String>? = null,
    val movementChoice: MovementChoice? = null,
    val traits: MonsterTraits = MonsterTraits(),
)
