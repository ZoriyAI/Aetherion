package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import ai.aetherion.server.PublicQuoteSpanFixture.spans
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Isolated request-local public quotation regression; integration acceptance belongs to the campaign suite. */
internal class PublicQuoteVisibilityTest {
    @Test
    fun hiddenPositionGapDoesNotRevealThePrivateEventBetweenVisibleDeclarations() {
        val data = scene()
        move(data, 10, "Открываю дверь.")
        move(data, 12, "Вхожу.")
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals(listOf("SPAN_1_2"), spans(data))
        val quote = quotes.resolve(SceneOffer("SPAN_1_2", "", "")) as PublicQuote
        assertEquals(declarations("Открываю дверь.", "Вхожу."), quote.text)
        assertFalse(quote.text.contains("10"))
        assertFalse(quote.text.contains("11"))
        assertFalse(quote.text.contains("12"))
    }

    @Test
    fun unconfirmedStatementsAndPrivateQuestionsBreakChronologySpans() {
        for (barrier in listOf("statement", "question")) {
            val data = scene()
            move(data, 1, "Рисую круг.")
            val middle = move(data, 2, "PRIVATE_SENTINEL")
            if (barrier == "statement") {
                middle.putNull("gm")
            } else {
                (middle.path("hero") as ObjectNode).put("kind", "QUESTION")
            }
            move(data, 3, "Ставлю камень.")
            val quotes = PublicSceneQuotes.offer(data)
            assertTrue(spans(data).isEmpty(), barrier)
            assertFalse(middle.has("wordsKey"))
            assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("SPAN_1_2", "", "")) }
        }
    }

    @Test
    fun projectionsWithoutPublicChronologyDoNotSupplySpans() {
        val data = scene()
        val first = move(data, 1, "Открываю коробку.").deepCopy()
        val second = move(data, 2, "Достаю ключ.").deepCopy()
        data.remove("publicChronology")
        data.putArray("recent").add(first).add(second)
        PublicSceneQuotes.offer(data)
        assertTrue(spans(data).isEmpty())
    }

    @Test
    fun staleSpanAndRowHandlesAreRemovedBeforeRebuildingTheMenu() {
        val data = scene()
        data.putArray("quoteSpans").add("SPAN_88_89")
        data.putArray("quoteKeys").add("WORDS_88")
        val invalid = move(data, 1, "Не подтверждено.")
        invalid.putNull("gm")
        listOf("wordsKey", "replyKey", "recapKey").forEach { invalid.put(it, "STALE") }
        PublicSceneQuotes.offer(data)
        assertTrue(spans(data).isEmpty())
        assertFalse(data.has("quoteKeys"))
        listOf("wordsKey", "replyKey", "recapKey").forEach { assertFalse(invalid.has(it)) }
    }

    @Test
    fun nonQuestionRequestsNeverGenerateSpansEvenWhenAStaleMenuIsPresent() {
        for (kind in listOf("FREE", "REST", "ATTACK")) {
            val data = scene(kind = kind)
            move(data, 1, "Первый ход.")
            move(data, 2, "Второй ход.")
            data.putArray("quoteSpans").add("SPAN_1_2")
            val quotes = PublicSceneQuotes.offer(data)
            assertTrue(spans(data).isEmpty(), kind)
            assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("SPAN_1_2", "", "")) }
        }
    }
}
