package ai.aetherion.server

import ai.aetherion.domain.Feet
import com.fasterxml.jackson.databind.JsonNode
import java.util.Locale

/** Stable rules identities. World names, culture, background and class cannot select a species. */
internal enum class HeroSpecies {
    AASIMAR,
    DRAGONBORN,
    DWARF,
    ELF,
    GNOME,
    GOLIATH,
    HALFLING,
    HUMAN,
    ORC,
    TIEFLING,
}

internal enum class ElvenLineage { DROW, HIGH, WOOD }

/** Public setting presentation for a rules prototype; no mechanical facts are accepted from text. */
@JvmRecord
internal data class SpeciesPrototype(val title: String, val description: String) {
    init {
        title.loreLine(45)
        description.loreLine(180)
    }
}

internal fun requireSpeciesPrototypes(entries: Map<HeroSpecies, SpeciesPrototype>) {
    require(entries.keys == HeroSpecies.entries.toSet())
    require(entries.values.map { it.title.trim().lowercase(Locale.ROOT) }.distinct().size == entries.size)
}

internal fun readSpeciesPrototypes(node: JsonNode): Map<HeroSpecies, SpeciesPrototype> {
    require(node.isObject)
    val entries = node.fields().asSequence().associate { (key, value) ->
        value.fieldsExactly("title", "description")
        HeroSpecies.valueOf(key) to SpeciesPrototype(value.text("title"), value.text("description"))
    }
    requireSpeciesPrototypes(entries)
    return entries
}

/** SRD 5.2.1 species: Wood Elf and Goliath walk 35 feet; the other supported prototypes walk 30. */
internal fun TrialHero.speciesSpeed(): Feet? = species?.let {
    Feet(if (it == HeroSpecies.GOLIATH || it == HeroSpecies.ELF && elvenLineage == ElvenLineage.WOOD) 35 else 30)
}
