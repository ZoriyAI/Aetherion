package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalWitnessStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val words = "Слышно ли что-нибудь на берегу?"

    @Test
    fun reviewStagesUseDifferentQuestionsWithoutPrimingTheModelWithTheInternalRoute() {
        val source = request("SOURCE", listOf("PAST", "PRESENT", "OTHER"))
        val confirm = request("CONFIRM", listOf("PAST", "OTHER"))
        assertNotEquals(instruction(source), instruction(confirm))
        assertTrue("предыдущих действий игроков и их последствий, выбирай OTHER" in instruction(source))
    }

    @Test
    fun returningToAPlaceEnablesOnlyTheVisibleChange() {
        val opening = mapOf("opening" to "На берегу шумит камыш.")
        request("DETAIL", listOf("UNKNOWN", "OPENING"), opening)
        request("DETAIL", listOf("UNKNOWN", "OPENING", "CHANGE"), opening + ("change" to "Загудел паром."))
    }

    private fun request(stage: String, sources: List<String>, facts: Map<String, String> = emptyMap()): JsonNode {
        val input = facts + ("current" to words)
        val request = capture(StoryRole.ACCOUNT_REVIEW, json.writeValueAsString(input + ("witnessInquiry" to stage)))
        assertFalse("witnessInquiry" in request.toString())
        assertEquals(json.valueToTree<JsonNode>(input), json.readTree(request.at("/messages/1/content").textValue()))
        assertEquals(0.0, request.required("temperature").doubleValue())
        assertEquals(listOf("source"), schema(request).required("required").map { it.textValue() })
        assertEquals(sources, schema(request).at("/properties/source/enum").map { it.textValue() })
        return request
    }
}
