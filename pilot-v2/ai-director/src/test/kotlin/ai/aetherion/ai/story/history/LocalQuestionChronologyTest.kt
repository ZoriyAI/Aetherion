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
}
