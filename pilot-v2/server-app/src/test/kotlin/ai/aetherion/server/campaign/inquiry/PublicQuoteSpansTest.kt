package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import ai.aetherion.server.PublicQuoteSpanFixture.spans
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Isolated request-local public quotation regression; integration acceptance belongs to the campaign suite. */
internal class PublicQuoteSpansTest {
    @Test
    fun questionOffersTwoToFourConsecutiveMovesUsingWordsIndexesRatherThanPositions() {
        val data = scene()
        val words = listOf("Рисую круг.", "Кладу камень в него.", "Рисую второй рядом.", "Перехожу ко второму.", "Осматриваюсь.")
        words.forEachIndexed { index, text -> move(data, 40 + index, text) }
        val quotes = PublicSceneQuotes.offer(data)
        val offered = spans(data)
        assertEquals(9, offered.size)
        assertEquals(offered.size, offered.distinct().size)
        val ranges = listOf(0 to 2, 0 to 3, 0 to 4, 1 to 3, 1 to 4, 1 to 5, 2 to 4, 2 to 5, 3 to 5)
        for ((start, end) in ranges) {
            val key = "SPAN_${start + 1}_$end"
            assertTrue(key in offered)
            assertEquals(
                PublicQuote(declarations(*words.subList(start, end).toTypedArray())),
                quotes.resolve(SceneOffer(key, "Модель переставила события.", "")),
            )
        }
        assertFalse("SPAN_40_41" in offered)
        assertFalse("SPAN_1_5" in offered)
    }

    @Test
    fun earlierProjectionsCanGiveTheFirstChronologyMoveALaterWordsIndex() {
        val data = scene()
        data.putArray("recent").addObject().apply {
            put("position", 90)
            putObject("hero").put("seat", "p2").put("kind", "FREE").put("words", "Смотрю назад.")
            putObject("gm").put("kind", "SCENE").put("reply", "Позади дорога.")
        }
        move(data, 20, "Ставлю чашу.")
        move(data, 21, "Лью воду.")
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals(listOf("SPAN_2_3"), spans(data))
        assertEquals(PublicQuote(declarations("Ставлю чашу.", "Лью воду.")), quotes.resolve(SceneOffer("SPAN_2_3", "", "")))
    }

    @Test
    fun repeatedIdenticalDeclarationsStayDistinctAndEnglishUsesTheGroupLocale() {
        val data = scene("EN")
        repeat(3) { move(data, it + 1, "Стучу.", "Стук слышен.") }
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals(listOf("WORDS_1", "WORDS_2", "WORDS_3"), data.path("publicChronology").map { it.path("wordsKey").asText() })
        assertTrue("SPAN_1_3" in spans(data))
        assertEquals(
            PublicQuote(declarations("Стучу.", "Стучу.", "Стучу.", english = true)),
            quotes.resolve(SceneOffer("SPAN_1_3", "Он постучал один раз.", "")),
        )
    }

    @Test
    fun aLargeHistoryOffersAtMostFifteenCompleteOptions() {
        val data = scene()
        repeat(20) { move(data, it + 1, "Шаг $it.") }
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals(15, spans(data).size)
        assertEquals(15, spans(data).distinct().size)
        spans(data).forEach { key ->
            val result = quotes.resolve(SceneOffer(key, "", "")) as PublicQuote
            assertTrue(result.text.length <= PUBLIC_LINE_LIMIT)
        }
    }
}
