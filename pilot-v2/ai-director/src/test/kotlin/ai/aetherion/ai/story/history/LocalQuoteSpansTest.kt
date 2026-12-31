package ai.aetherion.ai

import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Offered spans preserve quoted intentions without inferring outcomes or exposing input in instructions. */
internal class LocalQuoteSpansTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun evidenceOnlyRequestForbidsGeneratedProse() {
        val data = question().put("quoteOnly", true)
        data.putArray("quoteSpans").add("SPAN_3_1")
        val request = capture(StoryRole.GM, data.toString())
        val fields = schema(request).path("properties")
        assertTrue(fields.at("/kind/enum").any { it.asText() == "SPAN_3_1" })
        for (name in listOf("reply", "development")) {
            assertEquals(listOf(""), fields.path(name).path("enum").map { it.asText() })
        }
        assertTrue("выбери ANSWER для уточнения" in instruction(request))
    }

    @Test
    fun onlyCanonicalOfferedSpansWithBothWordsEndpointsEnterTheQuestionEnum() {
        val data = question()
        data.putArray("quoteSpans").add("SPAN_3_1").add("SPAN_3_1").add("SPAN_1_3")
            .add("SPAN_01_3").add("SPAN_1_1").add("SPAN_0_3").add("SPAN_1_100")
            .add("SPAN_1_2").add("SPAN_1_4").add("SPAN_1_3x").add("SPAN_2147483648_3")
            .addObject().put("span", "SPAN_1_3")
        val request = capture(StoryRole.GM, data.toString())
        assertEquals(
            listOf("WORDS_3", "REPLY_2", "WORDS_1", "RECAP_3", "SPAN_3_1", "SPAN_1_3", "ANSWER"),
            schema(request).at("/properties/kind/enum").map { it.asText() },
        )
        val guide = instruction(request)
        for (required in listOf("quoteSpans", "2–4 последовательных строк", "индексы wordsKey", "не position", "намерение", "исход")) {
            assertTrue(required in guide, required)
        }
        assertTrue("Не пересказывай творчески" in guide)
        assertTrue("Не подгоняй другую тему" in guide)
        assertFalse("Для нескольких ходов или разных частей вопроса выбери ANSWER" in guide)
        assertFalse("Секретный вопрос" in guide)
        assertEquals(data, json.readTree(request.at("/messages/1/content").asText()))
    }

    @Test
    fun spanOptionsAreBoundedDistinctAndNeverInvented() {
        val data = question()
        val quotes = data.putArray("quoteKeys")
        (1..20).forEach { quotes.add("WORDS_$it") }
        val spans = data.putArray("quoteSpans")
        (2..20).forEach { spans.add("SPAN_1_$it").add("SPAN_1_$it") }
        assertEquals((2..16).map { "SPAN_1_$it" }, offeredQuoteSpans(data))
        assertEquals(PublicQuoteSpanKey.MAX_OPTIONS, offeredQuoteSpans(data).size)
        data.putArray("quoteSpans").add("SPAN_3_9")
        assertEquals(listOf("SPAN_3_9"), offeredQuoteSpans(data))
    }

    @Test
    fun missingInvalidRepairArticleAndNonQuestionMenusCannotOfferSpans() {
        val absent = question()
        val invalid = question().apply { putArray("quoteSpans").add("SPAN_01_3").add("SPAN_1_2") }
        val repair = question().apply {
            putArray("quoteSpans").add("SPAN_3_1")
            put("answerOnly", true)
        }
        val article = question().apply {
            putArray("quoteSpans").add("SPAN_3_1")
            putArray("articleKeys").add("ARTICLE_1")
        }
        val nonQuestion = question().apply {
            putArray("quoteSpans").add("SPAN_3_1")
            putObject("current").put("kind", "FREE")
        }
        val noQuotes = json.readTree("""{"current":{"kind":"QUESTION"},"quoteSpans":["SPAN_3_1"]}""")
        for (data in listOf(absent, invalid, repair, article, nonQuestion, noQuotes)) {
            assertTrue(offeredQuoteSpans(data).isEmpty())
            val request = capture(StoryRole.GM, data.toString())
            assertFalse(schema(request).at("/properties/kind/enum").any { it.asText().startsWith("SPAN_") })
            assertFalse("2–4 последовательных строк" in instruction(request))
        }
        for (data in listOf(absent, invalid)) {
            assertTrue(
                "Для нескольких ходов или разных частей вопроса выбери ANSWER" in instruction(capture(StoryRole.GM, data.toString())),
            )
        }
    }

    @Test
    fun observationsRequireAnOfferedDeclarationAndItsLaterReply() {
        val data = question()
        data.putArray("quoteSpans").add("SPAN_3_1")
        data.putArray("observations").add("OBS_3_1").add("OBS_1_3").add("OBS_03_1").add("OBS_3_1")
        assertTrue(offeredObservations(data).isEmpty())
        data.withArray("quoteKeys").add("REPLY_1")
        assertEquals(listOf("OBS_3_1"), offeredObservations(data))
        val request = capture(StoryRole.GM, data.toString())
        assertTrue(schema(request).at("/properties/kind/enum").any { it.asText() == "OBS_3_1" })
        assertTrue("OBS_i_j" in instruction(request))
        assertFalse("Секретный вопрос" in instruction(request))
        assertTrue(offeredObservations(data.put("quoteOnly", true)).isEmpty())
    }

    private fun question() = json.createObjectNode().apply {
        putObject("current").put("kind", "QUESTION").put("words", "Секретный вопрос о количестве и расположении.")
        putArray("quoteKeys").add("WORDS_3").add("REPLY_2").add("WORDS_1").add("RECAP_3")
        putArray("publicChronology").addObject().put("position", 70).put("wordsKey", "WORDS_3")
    }
}
