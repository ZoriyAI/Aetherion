package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalPrivateAnswerTest : LocalStoryRequestFixture() {
    @Test
    fun repairCannotSelectAnotherSourceAndMustAskIfEvidenceIsMissing() {
        val scene = """{"current":{"kind":"QUESTION","words":"Что случилось?"},"answerOnly":true,"newsTopics":{"NEWS_OPENING":"Мастер"}}"""
        val request = capture(StoryRole.GM, scene)
        val fields = request.at("/response_format/json_schema/schema/properties")
        assertEquals(listOf("ANSWER"), fields.at("/kind/enum").map { it.asText() })
        assertEquals(listOf(""), fields.at("/development/enum").map { it.asText() })
        assertTrue("одной строкой" in instruction(request))
        assertTrue("непустой" in instruction(request))
        assertTrue("уточняющий вопрос" in instruction(request))
    }
}
