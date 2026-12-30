package ai.aetherion.domain

enum class SpellSchool { ABJURATION, CONJURATION, DIVINATION, ENCHANTMENT, EVOCATION, ILLUSION, NECROMANCY, TRANSMUTATION }

enum class SpellComponent { V, S, M }

enum class SpellClass { BARD, CLERIC, DRUID, PALADIN, RANGER, SORCERER, WARLOCK, WIZARD }

sealed interface SpellRange {
    data class DistanceFeet(val feet: Feet) : SpellRange {
        init {
            require(feet.value > 0) { "Spell distance in feet must be positive." }
        }
    }

    data class DistanceMiles(val miles: Int) : SpellRange {
        init {
            require(miles > 0) { "Spell distance in miles must be positive." }
        }
    }

    data object Self : SpellRange
    data object Touch : SpellRange
    data object Sight : SpellRange
    data object Special : SpellRange
    data object Unlimited : SpellRange
}

object SpellRangeParser {
    private val feetRegex = Regex("""^([1-9][0-9]*)\s+(?:foot|feet)$""")
    private val milesRegex = Regex("""^([1-9][0-9]*)\s+(?:mile|miles)$""")

    fun parse(raw: String): SpellRange {
        val text = raw.trim()
        require(text.isNotEmpty()) { "Spell range cannot be blank." }
        return when (text) {
            "Self" -> SpellRange.Self
            "Touch" -> SpellRange.Touch
            "Sight" -> SpellRange.Sight
            "Special" -> SpellRange.Special
            "Unlimited" -> SpellRange.Unlimited
            else -> parseNumeric(text)
        }
    }

    private fun parseNumeric(text: String): SpellRange {
        feetRegex.matchEntire(text)?.let { m ->
            return SpellRange.DistanceFeet(Feet(m.groupValues[1].toInt()))
        }
        milesRegex.matchEntire(text)?.let { m ->
            return SpellRange.DistanceMiles(m.groupValues[1].toInt())
        }
        throw IllegalArgumentException("Unsupported spell range descriptor: $text")
    }
}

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
) {
    val range: SpellRange? = rangeText?.let(SpellRangeParser::parse)
    fun parsedRange(): SpellRange? = range

    fun parsedCastingTime(): SpellCastingTime? = castingTime?.let(SpellCastingTimeParser::parse)
}
