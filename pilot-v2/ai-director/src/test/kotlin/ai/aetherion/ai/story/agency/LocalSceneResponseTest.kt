package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

internal class LocalSceneResponseTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun responseToTheCurrentActPrecedesBackdropEvenAfterAnUnrelatedTurnOrARepair(repair: Boolean) {
        val acts = mapOf("RU" to "Убираю нить в карман.", "EN" to "I hold my palm against the cool stone.")
        for ((language, words) in acts) {
            val data = json.createObjectNode()
            data.putObject("group").putObject("worldTerms").put("locale", language)
            data.putObject("current").put("kind", "FREE").put("seat", "p2").put("words", words)
            data.putArray("recent").addObject().putObject("hero").put("seat", "p1").put("words", "…")
            if (repair) data.put("worldResponseOnly", true).put("narrationIssue", "REPEATED_EXCHANGE")

            val request = capture(StoryRole.GM, data.toString())
            val sent = json.readTree(request.at("/messages/1/content").asText())
            val task = instruction(request)
            assertEquals(data, sent)
            assertEquals("current", sent.fieldNames().asSequence().last())
            assertTrue("Сначала отличи вопрос, условие и отказ" in task)
            assertTrue("Для вопроса без попытки действовать выбери SCENE" in task)
            assertTrue("неизвестно" in task)
            assertTrue("Первое предложение reply" in task)
            assertTrue("другом действии" in task)
            assertTrue("никто не заметил" in task)
            assertFalse("Начни reply с наблюдаемой детали места" in task)
            assertFalse(words in task)
            assertFalse("Первое предложение reply" in instruction(capture(StoryRole.ACTIVITY, data.toString())))
        }
    }
}
