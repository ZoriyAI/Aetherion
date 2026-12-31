package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Fresh extraction extends only its own schema; ordinary drafts receive input guidance, not new output fields. */
internal class LocalOpeningAnchorsStoryTest : ResidentRolesRequestFixture() {
    @Test
    fun onlyFailedFreshExtractionGetsSpecificInstructionsForSelectingShorterLiteralSpans() {
        val query = json.createObjectNode().put("openingRosterQuery", true).put("openingAnchorsQuery", true)
        val first = request(StoryRole.ARCHITECT, query)
        val signal = "Проверь каждую цитату"
        assertFalse(signal in instruction(first))
        query.put("validationError", "INVALID_OPENING_ROSTER")
        assertFalse(signal in instruction(request(StoryRole.ARCHITECT, query)))
        query.put("validationError", "INVALID_OPENING_ANCHORS")
        val retry = request(StoryRole.ARCHITECT, query)
        assertTrue(signal in instruction(retry))
        assertEquals(schema(first), schema(retry))
        assertEquals(query, json.readTree(retry.at("/messages/1/content").asText()))
        query.putArray("existingPeople")
        assertFalse(signal in instruction(request(StoryRole.ARCHITECT, query)))
    }

    @Test
    fun freshExtractionNegotiatesThreeShortLiteralFeaturesAndRetainsConservativeBudget() {
        val data = json.readTree("""{"openingRosterQuery":true,"openingAnchorsQuery":true,"premise":"Stone arches are here."}""")
        val response = """{"countText":null,"residents":[],"explicitCount":null,"openingAnchors":["Stone arches"]}"""
        val captured = request(StoryRole.ARCHITECT, data, response)
        val shape = schema(captured)
        assertEquals(LocalOpeningRosterStory.fields + "openingAnchors", shape.path("required").map { it.asText() })
        assertEquals(3, shape.at("/properties/openingAnchors/maxItems").asInt())
        assertEquals(120, shape.at("/properties/openingAnchors/items/maxLength").asInt())
        assertEquals(0.0, captured.path("temperature").asDouble())
        assertEquals(1024, captured.path("max_tokens").asInt())
        assertEquals(data, json.readTree(captured.at("/messages/1/content").asText()))
        val guide = instruction(captured)
        for (term in listOf("дословных", "положительные", "начальной сцене", "запреты", "отрицания", "гипотезы", "openingAnchors:[]")) {
            assertTrue(term in guide, term)
        }
        val editing = (data.deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()).apply { putArray("existingPeople") }
        assertFalse(schema(request(StoryRole.ARCHITECT, editing)).path("properties").has("openingAnchors"))
    }

    @Test
    fun groundedAnchorsGuideVisibleDraftFieldsWithoutChangingAnyResponseShape() {
        val baseline = json.readTree("""{"sceneResidents":true,"residentRoles":true}""")
        val marked = baseline.deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>().apply {
            set<JsonNode>("openingAnchors", json.readTree("""["stone arches"]"""))
        }
        val captured = request(StoryRole.ARCHITECT, marked)
        assertEquals(schema(request(StoryRole.ARCHITECT, baseline)), schema(captured))
        assertTrue("В place или opening явно покажи каждый" in instruction(captured))
        assertTrue("OPENING_ANCHOR_MISSING" in instruction(captured))
        marked.putObject("editingDraft")
        assertFalse("OPENING_ANCHOR_MISSING" in instruction(request(StoryRole.ARCHITECT, marked)))
    }

    @Test
    fun focusedAnchorRepairRetainsFullResponseShapeAndConstrainsUnaffectedFields() {
        val baseline = json.readTree("""{"sceneResidents":true,"residentRoles":true,"openingAnchors":["stone arches"]}""")
        val marked = baseline.deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>().apply {
            put("validationError", "OPENING_ANCHOR_MISSING")
            set<JsonNode>(
                "openingAnchorRepair",
                json.readTree(
                    """{"missingAnchors":["stone arches"],"draft":{"place":"Quay","opening":"Morning","person":"Lina","need":"Repair a boat"}}""",
                ),
            )
        }
        val captured = request(StoryRole.ARCHITECT, marked)
        assertEquals(schema(request(StoryRole.ARCHITECT, baseline)).path("required"), schema(captured).path("required"))
        assertEquals(listOf("Lina"), schema(captured).at("/properties/person/enum").map { it.asText() })
        assertEquals(listOf("Repair a boat"), schema(captured).at("/properties/need/enum").map { it.asText() })
        assertEquals(listOf("Stone arches · Quay"), schema(captured).at("/properties/place/enum").map { it.asText() })
        assertFalse(schema(captured).at("/properties/opening").has("enum"))
        assertTrue("openingAnchorRepair" in instruction(captured))
        assertEquals(marked, json.readTree(captured.at("/messages/1/content").asText()))
    }
}
