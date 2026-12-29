package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class HeroHeritageTest {
    private val legacy = """{"seat":"p1","character":"Леон","basis":"FIGHTER","skin":null}"""

    @Test
    fun `heritage is optional strict player text with inclusive one and sixty character bounds`() {
        for (heritage in listOf("Я", "А".repeat(60), "Народ речных островов", "River-folk")) {
            val data = trialJson.readTree(legacy).deepCopy<ObjectNode>().put("heritage", heritage)
            val hero = trialJson.treeToValue(data, TrialHero::class.java)
            assertEquals(heritage, hero.heritage)
            assertNull(hero.gender)
            assertEquals(data, trialJson.valueToTree<JsonNode>(hero))
            assertFalse(trialJson.valueToTree<JsonNode>(hero).has("gender"))
        }
    }

    @Test
    fun `missing heritage preserves legacy bytes and presentation does not establish a people`() {
        val hero = trialJson.readValue(legacy, TrialHero::class.java)
        assertNull(hero.heritage)
        assertEquals(legacy, trialJson.writeValueAsString(hero))
        val renamed = hero.copy(character = "Житель островов", skin = "Наследник речного народа")
        assertNull(renamed.heritage)
        assertFalse(trialJson.valueToTree<JsonNode>(renamed).has("heritage"))
    }

    @Test
    fun `heritage rejects explicit null other types blank long controls markup and URLs`() {
        for (heritage in invalidHeroHeritages()) {
            val data = trialJson.readTree(legacy).deepCopy<ObjectNode>()
            data.set<JsonNode>("heritage", trialJson.valueToTree(heritage))
            assertThrows(IllegalArgumentException::class.java) { trialJson.treeToValue(data, TrialHero::class.java) }
        }
        val hero = trialJson.readValue(legacy, TrialHero::class.java)
        assertThrows(IllegalArgumentException::class.java) { hero.copy(heritage = "https://example.org") }
    }
}

internal fun invalidHeroHeritages(): List<Any?> = listOf(
    null, 1, true, emptyList<String>(), emptyMap<String, String>(), "", " ", "Я".repeat(61), "123",
    "Народ\nреки", "Народ\u200B", "<Народ>", "[Народ]", "https://example.org", "example.org", "Народ\u2028реки",
)
