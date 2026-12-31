package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** QUESTION consumes chronology as attributed public speech, never as mechanical evidence. */
internal class LocalQuestionChronologyTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun explainsOriginalPositionAndSpeechOnlyWhilePreservingTheExistingAnswerContract() {
        val input = """{"current":{"kind":"QUESTION","seat":"p1","words":"Напомни порядок реплик."},
            "publicChronology":[{"position":7,"hero":{"seat":"p1","kind":"FREE","words":"Мой вариант второй."},"gm":null},
            {"position":9,"hero":{"seat":"p2","kind":"FREE","words":"Тоже второй."},"gm":{"kind":"SCENE","reply":"Ответ.","development":"Следствие."}}]}"""
        val request = capture(StoryRole.GM, input)
        val guide = instruction(request)
        assertTrue("порядке position" in guide)
        assertTrue("меньшая была раньше" in guide)
        assertTrue("gm=null" in guide)
        assertTrue("не действие, согласие собеседника или результат игры" in guide)
        assertTrue("недоступные и более старые записи здесь не показаны" in guide)
        assertFalse("Мой вариант второй" in guide || "Тоже второй" in guide)
        assertEquals(json.readTree(input), json.readTree(request.at("/messages/1/content").asText()))
        assertEquals(listOf("ANSWER"), schema(request).at("/properties/kind/enum").map { it.asText() })
        assertEquals(setOf("kind", "reply", "development"), schema(request).path("properties").fieldNames().asSequence().toSet())
    }

    @Test
    fun preserveSpatialRelationsInActionRepairAndRecallWithoutEmbeddingPlayerText() {
        checkGuidance("FREE", "worldResponseOnly")
        checkGuidance("QUESTION", "answerOnly")
    }

    @Test
    fun onlyOfferedHistoryKeysAreSelectableAndRepairCannotQuote() {
        val data = json.createObjectNode()
        data.putObject("current").put("kind", "QUESTION").put("words", "Напомни, что я сделал и что получилось.")
        data.putArray("quoteKeys").add("RECAP_3").add("RECAP_0").add("RECAP_003").add("RECAP_100").add("RECAP_3x")
        val request = capture(StoryRole.GM, data.toString())
        assertEquals(listOf("RECAP_3", "ANSWER"), schema(request).at("/properties/kind/enum").map { it.asText() })
        assertTrue("recapKey" in instruction(request))
        data.put("answerOnly", true)
        val repair = capture(StoryRole.GM, data.toString())
        assertEquals(listOf("ANSWER"), schema(repair).at("/properties/kind/enum").map { it.asText() })
        assertFalse("recapKey" in instruction(repair))
    }

    private fun checkGuidance(kind: String, repairKey: String) {
        val data = json.createObjectNode()
        data.putObject("current").put("kind", kind).put("words", "Ставлю фонарь возле ворот.")
        if (kind == "QUESTION") data.putArray("quoteKeys").add("REPLY_1")
        val original = instruction(capture(StoryRole.GM, data.toString()))
        if (kind == "QUESTION") assertTrue("одной записи" in original)
        data.put(repairKey, true)
        val repair = instruction(capture(StoryRole.GM, data.toString()))
        for (guide in listOf(original, repair)) {
            assertTrue("расположение" in guide, kind)
            assertFalse("фонарь" in guide)
        }
    }
}
