package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalArchitectPremiseTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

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
            val request = capture(StoryRole.ARCHITECT, data.toString())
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
