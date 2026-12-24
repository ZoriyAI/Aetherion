package ai.aetherion.domain

enum class SpellSchool { ABJURATION, CONJURATION, DIVINATION, ENCHANTMENT, EVOCATION, ILLUSION, NECROMANCY, TRANSMUTATION }

enum class SpellComponent { V, S, M }

enum class SpellClass { BARD, CLERIC, DRUID, PALADIN, RANGER, SORCERER, WARLOCK, WIZARD }

data class SpellFacts(
    val circle: Int,
    val ritual: Boolean,
    val concentration: Boolean,
    val castingTime: String? = null,
    val school: SpellSchool? = null,
    val rangeText: String? = null,
    val components: Set<SpellComponent>? = null,
    val durationText: String? = null,
    val classes: Set<SpellClass>? = null,
)
