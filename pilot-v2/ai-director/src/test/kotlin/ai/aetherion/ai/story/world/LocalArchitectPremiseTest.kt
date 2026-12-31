package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalArchitectPremiseTest : ResidentRolesRequestFixture() {

    @Test
    fun `fresh opening variation stays in current request and never changes extraction or saved draft guidance`() {
        val data = json.readTree(
            """{"premise":"Ari waits by the repaired lighthouse.","sceneResidents":true,
            "residentRoles":true,"placeMemory":true,"worldTerms":{"locale":"EN"},
            "openingVariation":{"nonce":"current-only","focus":["history","socialTies","needs","place","conflict","agency"]}}
            """,
        ) as com.fasterxml.jackson.databind.node.ObjectNode
        val request = request(StoryRole.ARCHITECT, data)
        assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
        val guide = instruction(request)
        val requirements = listOf(
            "openingVariation", "историю места", "связи жителей", "потребности", "устройство места",
            "интересов", "отказаться", "premise", "других миров", "шаблон",
        )
        for (term in requirements) {
            assertTrue(term in guide, term)
        }
        assertFalse("current-only" in guide)
        assertEquals(0.82, request.path("temperature").asDouble())
        val repair = data.deepCopy().put("validationError", "shape")
        assertEquals(0.35, request(StoryRole.ARCHITECT, repair).path("temperature").asDouble())
        assertEquals(1800, request.path("max_tokens").asInt())
        assertEquals(1800, request(StoryRole.ARCHITECT, repair).path("max_tokens").asInt())
        val regular = data.deepCopy().apply { remove("openingVariation") }
        assertEquals(900, request(StoryRole.ARCHITECT, regular).path("max_tokens").asInt())
        assertEquals(schema(request), schema(request(StoryRole.ARCHITECT, data.deepCopy().apply { remove("openingVariation") })))
        for (ordinary in listOf(
            data.deepCopy().apply { remove("openingVariation") },
            data.deepCopy().put("openingRosterQuery", true),
            data.deepCopy().apply { set<com.fasterxml.jackson.databind.JsonNode>("editingDraft", json.createObjectNode()) },
        )) {
            assertFalse("openingVariation" in instruction(request(StoryRole.ARCHITECT, ordinary)))
        }
    }

    @Test
    fun `architect preserves the specified opening situation before adding optional opportunities`() {
        val premise = "У маяка уже собраны обломки лодки. Смотритель стоит рядом. Без жертв и заранее верного решения."
        val base = json.createObjectNode().put("premise", premise)
        val researched = base.deepCopy().apply {
            set<com.fasterxml.jackson.databind.node.ObjectNode>(
                "worldTerms",
                json.createObjectNode().set("setting", json.readTree("""{"principles":["Встреча начнётся на рынке"]}""")),
            )
            set<com.fasterxml.jackson.databind.JsonNode>("editingDraft", json.readTree("""{"place":"Рынок"}"""))
        }
        for (data in listOf(base, researched)) {
            val request = request(StoryRole.ARCHITECT, data)
            assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
            val task = instruction(request)
            for (requirement in listOf(
                "место, условия и уже совершившиеся события",
                "place и opening",
                "только если оно не задано",
                "premise важнее worldTerms",
                "не превращай их в будущее задание central или side",
                "Не выдумывай предшествующие действия героев",
                "Не назначай заранее верное решение",
            )) {
                assertTrue(requirement in task, requirement)
            }
            assertFalse(premise in task)
            assertFalse("Рынок" in task)
        }
    }
}
