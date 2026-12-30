package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class SpeciesTest {
    private val legacy = """{"seat":"p1","character":"Леон","basis":"FIGHTER","skin":null}"""
    private val hero = trialJson.readValue(legacy, TrialHero::class.java)

    @Test
    fun `legacy hero and world terms preserve exact bytes and unknown choice`() {
        assertNull(hero.species)
        assertNull(hero.elvenLineage)
        assertNull(hero.speciesSpeed())
        assertEquals(legacy, trialJson.writeValueAsString(hero))
        val terms = """{"locale":"RU","names":{}}"""
        assertEquals(terms, trialJson.writeValueAsString(trialJson.readValue(terms, WorldTerms::class.java)))
    }

    @Test
    fun `all ten species and each elven lineage round trip independently of culture class and background`() {
        assertEquals(10, HeroSpecies.entries.size)
        for (species in HeroSpecies.entries) {
            val lineages = if (species == HeroSpecies.ELF) ElvenLineage.entries else listOf(null)
            for (lineage in lineages) {
                assertAcrossClasses(species, lineage)
            }
        }
        assertNull(hero.copy(heritage = "Высокий эльф", skin = "Голиаф").speciesSpeed())
    }

    private fun assertAcrossClasses(species: HeroSpecies, lineage: ElvenLineage?) {
        for (basis in ClassBasis.entries) {
            val chosen = hero.copy(basis = basis, heritage = "Люди речных островов", species = species, elvenLineage = lineage)
            val group = Company("p1", "Мир островов", listOf(chosen))
            assertEquals(group, trialJson.readValue(trialJson.writeValueAsString(group), Company::class.java))
            val speed = if (species == HeroSpecies.GOLIATH || lineage == ElvenLineage.WOOD) 35 else 30
            assertEquals(speed, chosen.speciesSpeed()?.value)
            assertEquals("Люди речных островов", chosen.heritage)
        }
    }

    @Test
    fun `strict hero reader rejects present null coercion unknown codes and misplaced lineage`() {
        val invalid: List<Any?> =
            listOf(null, 30, true, false, 1.5, "", "elf", " ELF", "UNKNOWN", emptyList<String>(), emptyMap<String, String>())
        for (field in listOf("species", "elvenLineage")) {
            for (value in invalid) {
                val node = trialJson.readTree(legacy).deepCopy<ObjectNode>()
                node.set<JsonNode>(field, trialJson.valueToTree(value))
                assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, TrialHero::class.java) }
            }
        }
        for (node in listOf(
            trialJson.readTree(legacy).deepCopy<ObjectNode>().put("species", "ELF"),
            trialJson.readTree(legacy).deepCopy<ObjectNode>().put("species", "HUMAN").put("elvenLineage", "WOOD"),
            trialJson.readTree(legacy).deepCopy<ObjectNode>().put("elvenLineage", "DROW"),
            trialJson.readTree(legacy).deepCopy<ObjectNode>().put("species", "HUMAN").put("speciesBonus", 35),
        )) {
            assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(node, TrialHero::class.java) }
        }
    }

    @Test
    fun `species catalog rejects missing unknown extra null coercion and duplicate titles`() {
        val valid = trialJson.valueToTree<ObjectNode>(speciesTerms())
        val wrongMaps: List<Any?> = listOf(null, emptyMap<String, String>(), emptyList<String>(), "species", 9, true)
        for (value in wrongMaps) {
            val node = valid.deepCopy()
            node.set<JsonNode>("species", trialJson.valueToTree(value))
            assertThrows(IllegalArgumentException::class.java) { readWorldTerms(node) }
        }
        val missing = valid.deepCopy()
        (missing["species"] as ObjectNode).remove("AASIMAR")
        assertThrows(IllegalArgumentException::class.java) { readWorldTerms(missing) }
        val unknown = valid.deepCopy()
        (unknown["species"] as ObjectNode).set<JsonNode>("OTHER", unknown["species"]["HUMAN"])
        assertThrows(IllegalArgumentException::class.java) { readWorldTerms(unknown) }
        val duplicate = valid.deepCopy()
        (duplicate["species"]["HUMAN"] as ObjectNode).put("title", "  " + duplicate["species"]["ELF"]["title"].asText().lowercase())
        assertThrows(IllegalArgumentException::class.java) { readWorldTerms(duplicate) }
        for (field in listOf("title", "description")) {
            val values: List<Any?> = listOf(null, 2, false, emptyList<String>(), emptyMap<String, String>(), "", " ")
            for (value in values) {
                val node = valid.deepCopy()
                (node["species"]["HUMAN"] as ObjectNode).set<JsonNode>(field, trialJson.valueToTree(value))
                assertThrows(IllegalArgumentException::class.java) { readWorldTerms(node) }
            }
        }
        val extra = valid.deepCopy()
        (extra["species"]["HUMAN"] as ObjectNode).put("speed", 35)
        assertThrows(IllegalArgumentException::class.java) { readWorldTerms(extra) }
    }

    @Test
    fun `species presentation requires safe bounded lore in both languages`() {
        SpeciesPrototype("Я".repeat(45), "Я".repeat(180))
        SpeciesPrototype("Children of dawn", "They keep stories along the river.")
        for (text in listOf("https://site.test", "пример.ru", "<b>Народ</b>", "[Народ]", "Народ\nводы", "Народ\u200B", "`folk`")) {
            assertThrows(IllegalArgumentException::class.java) { SpeciesPrototype(text, "Описание народа") }
            assertThrows(IllegalArgumentException::class.java) { SpeciesPrototype("Народ", text) }
        }
        assertThrows(IllegalArgumentException::class.java) { SpeciesPrototype("Я".repeat(46), "Описание") }
        assertThrows(IllegalArgumentException::class.java) { SpeciesPrototype("Имя", "Я".repeat(181)) }
    }

    @Test
    fun `typed species survives absent presentation while safe context retains a present complete map`() {
        val chosen = hero.copy(species = HeroSpecies.ELF, elvenLineage = ElvenLineage.HIGH)
        for (terms in listOf(null, WorldTerms("RU", emptyMap()))) {
            val manual = Company("p1", "Мир", listOf(chosen), terms)
            assertEquals(manual, trialJson.readValue(trialJson.writeValueAsString(manual), Company::class.java))
            assertEquals(chosen, manual.architectGroup().heroes.single())
        }
        val group = speciesCompany(listOf(chosen))
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Что видно?")
        for (projection in listOf(group.narrationGroup(line), group.architectGroup())) {
            assertEquals(group.worldTerms?.species, projection.worldTerms?.species)
            assertEquals(projection, trialJson.readValue(trialJson.writeValueAsString(projection), Company::class.java))
            assertTrue(projection.worldTerms?.names?.isEmpty() == true)
        }
        val context = trialJson.readTree(
            Evening(group, Setting("Берег", "Таир", "Свет", "Вечер", "Канат", "Лодка"), emptyList()).context(line),
        )
        assertEquals("ELF", context.at("/group/heroes/0/species").asText())
        assertEquals("HIGH", context.at("/group/heroes/0/elvenLineage").asText())
        assertFalse(context.at("/group/worldTerms/species").isMissingNode)
    }
}

internal fun speciesTerms(prefix: String = "Народ") = WorldTerms(
    "RU",
    emptyMap(),
    species = HeroSpecies.entries.associateWith { SpeciesPrototype("$prefix ${it.name}", "Живут у реки и хранят память мира.") },
)

internal fun speciesCompany(heroes: List<TrialHero>) = Company("p1", "Мир островов", heroes, speciesTerms())
