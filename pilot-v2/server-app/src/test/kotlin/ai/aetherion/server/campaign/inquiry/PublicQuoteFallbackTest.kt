package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import ai.aetherion.server.PublicQuoteSpanFixture.spans
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Request-local fallback evidence only; no campaign storage or owner history is touched. */
internal class PublicQuoteFallbackTest {
    private val clarification = SceneOffer("ANSWER", "Вас интересуют недавние события или то, что происходит сейчас?", "")
    private val first = "Рисую два круга."
    private val second = "Кладу камень в первый круг."

    @Test
    fun rejectedPastConfirmationCanSelectAnExactPublicSpanWithoutReopeningOtherTopics() {
        val data = context()
        move(data, 11, first)
        move(data, 12, second)
        val before = data.toString()
        val roles = mutableListOf<StoryRole>()
        val director = fallbackDirector(roles) { offered ->
            assertEquals(listOf("SPAN_1_2"), spans(offered))
            SceneOffer("SPAN_1_2", "Камень оказался в третьем круге.", "")
        }

        assertEquals(PublicQuote(declarations(first, second)), WitnessInquiry(director, "Какие заявки были по порядку?").question(before))
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACCOUNT_REVIEW, StoryRole.GM), roles)
        assertEquals(before, data.toString())
    }

    @Test
    fun anUngroundedAnswerKeepsTheOriginalClarificationWithoutAnotherModelAttempt() {
        val data = context()
        move(data, 11, first)
        move(data, 12, second)
        val roles = mutableListOf<StoryRole>()
        val director = fallbackDirector(roles) { offered ->
            assertTrue(spans(offered).contains("SPAN_1_2"))
            SceneOffer("ANSWER", "Все камни исчезли и кругов больше нет.", "")
        }

        assertEquals(clarification, WitnessInquiry(director, "Какие заявки были по порядку?").question(data.toString()))
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACCOUNT_REVIEW, StoryRole.GM), roles)
    }

    @Test
    fun missingOrInvalidPublicQuotesPreserveTheOriginalTwoReviewCalls() {
        for (invalidRows in listOf(false, true)) {
            val data = context()
            if (invalidRows) {
                (move(data, 11, first).path("hero") as ObjectNode).put("kind", "QUESTION")
                (move(data, 12, second).path("gm") as ObjectNode).put("kind", "ANSWER")
            }
            val roles = mutableListOf<StoryRole>()
            val director = fallbackDirector(roles) { error("Unexpected ordinary GM request") }

            assertEquals(clarification, WitnessInquiry(director, "Какие заявки были по порядку?").question(data.toString()))
            assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACCOUNT_REVIEW), roles)
        }
    }

    @Test
    fun englishClarificationPreservesOlderEvidencePastSixRemarks() {
        val data = context()
        (data.at("/group/worldTerms") as ObjectNode).put("locale", "EN")
        data.putArray("recent").add(move(scene(), 1, first))
        repeat(6) { move(data, it + 2, "Someone speaks.").putNull("gm") }
        val roles = mutableListOf<StoryRole>()
        val director = fallbackDirector(roles) { offered ->
            assertTrue(offered.at("/selections/WORDS_1").asText().contains(first))
            assertFalse(offered.has("recent") || offered.has("publicChronology"))
            assertTrue(spans(offered).isEmpty())
            SceneOffer("ANSWER", "", "")
        }
        val result = WitnessInquiry(director, "What was there?").question(data.toString())
        assertEquals(SceneOffer("ANSWER", "Are you asking about recent events or what is happening now?", ""), result)
    }

    private fun context() = scene().apply {
        putObject("newsTopics").put("NEWS_OPENING", "Рыбачка")
        putObject("marketTopics").put("MARKET_OPENING", "Лавка")
        putObject("serviceTopics").put("SERVICE_OPENING", "Переправа")
        putObject("memoryTopics").put("MEMORY_OPENING", "Прошлая встреча")
    }

    private fun fallbackDirector(roles: MutableList<StoryRole>, ordinary: (ObjectNode) -> SceneOffer) = StoryPort { role, request ->
        roles += role
        val offered = trialJson.readTree(request) as ObjectNode
        when (roles.size) {
            1, 2 -> {
                assertEquals(StoryRole.ACCOUNT_REVIEW, role)
                assertEquals(if (roles.size == 1) "SOURCE" else "CONFIRM", offered.path("witnessInquiry").asText())
                trialJson.writeValueAsString(mapOf("source" to if (roles.size == 1) "PAST" else "OTHER"))
            }
            3 -> {
                assertEquals(StoryRole.GM, role)
                for (topic in listOf("newsTopics", "marketTopics", "serviceTopics", "memoryTopics")) {
                    assertFalse(offered.has(topic))
                }
                trialJson.writeValueAsString(ordinary(offered))
            }
            else -> error("Unexpected extra model attempt")
        }
    }
}
