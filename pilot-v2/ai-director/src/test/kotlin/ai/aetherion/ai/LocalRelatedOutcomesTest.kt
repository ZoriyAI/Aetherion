package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalRelatedOutcomesTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun resolvingContradictoryTopicsDoesNotOfferAnotherSource() {
        val data = """{"reviewAccounts":[{"position":9}],"current":{"kind":"QUESTION","words":"Напомни."},
            "newsTopics":{"NEWS_SECOND":"Ива"}}"""
        val request = capture(StoryRole.GM, data)
        val choices = request.at("/response_format/json_schema/schema/properties/kind/enum")
        assertEquals(listOf("ANSWER", "NEWS_SECOND"), choices.map { it.asText() })
        assertTrue("reviewAccounts" in instruction(request))
        assertFalse("MY_HIRES" in instruction(request))
    }

    @Test
    fun reportsCanInformButNeverOverruleTheGmOrMakeAllResidentsWitnesses() {
        val plain = """{"current":{"kind":"FREE","words":"Показываю знак."},"continuity":{"evidence":[]}}"""
        val data = json.readTree(plain)
        assertFalse("relatedOutcomes" in instruction(capture(StoryRole.GM, plain)))
        val related = (data["continuity"] as ObjectNode).putArray("relatedOutcomes")
        for (index in listOf(2, 11, 13)) {
            related.addObject().put("position", index).put("reply", "Запись $index").put("development", "Итог $index")
        }
        for (kind in listOf("FREE", "QUESTION")) {
            (data["current"] as ObjectNode).put("kind", kind)
            val request = capture(StoryRole.GM, data.toString())
            val task = instruction(request)
            assertTrue("relatedOutcomes" in task)
            assertTrue("Слух" in task && "свидетельства" in task)
            assertFalse("Запись 11" in task)
            assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
        }
    }
}
