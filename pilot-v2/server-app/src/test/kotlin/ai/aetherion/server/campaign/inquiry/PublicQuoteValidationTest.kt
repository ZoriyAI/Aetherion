package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import ai.aetherion.server.PublicQuoteSpanFixture.spans
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Isolated request-local public quotation regression; integration acceptance belongs to the campaign suite. */
internal class PublicQuoteValidationTest {
    @Test
    fun completeDeclarationsAtThePublicLimitAreAllowedButNeverTruncated() {
        for (length in listOf(PUBLIC_LINE_LIMIT, PUBLIC_LINE_LIMIT + 1)) {
            val data = scene()
            val first = "а".repeat(260)
            val overhead = declarations(first, "").length
            val second = "б".repeat(length - overhead)
            assertEquals(length, declarations(first, second).length)
            move(data, 1, first)
            move(data, 2, second)
            val quotes = PublicSceneQuotes.offer(data)
            if (length == PUBLIC_LINE_LIMIT) {
                assertEquals(listOf("SPAN_1_2"), spans(data))
                assertEquals(PublicQuote(declarations(first, second)), quotes.resolve(SceneOffer("SPAN_1_2", "", "")))
            } else {
                assertTrue(spans(data).isEmpty())
                assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("SPAN_1_2", "", "")) }
            }
        }
    }

    @Test
    fun malformedUnknownAndEffectBearingSpansAreRejectedRepeatedlyWithoutEchoingUntrustedData() {
        val data = scene()
        move(data, 1, "Первый ход.")
        move(data, 2, "Второй ход.")
        val quotes = PublicSceneQuotes.offer(data)
        val before = data.toString()
        val hostile = "PRIVATE_HOSTILE_PAYLOAD"
        val invalid = listOf("SPAN_1_99", "SPAN_1_1", "SPAN_01_2", "SPAN_1_2_3", "SPAN_$hostile", "SPAN_0_2")
        for (key in invalid + invalid) {
            val error = assertThrows(IllegalArgumentException::class.java) {
                quotes.resolve(SceneOffer(key, hostile, ""))
            }
            assertFalse(error.message.orEmpty().contains(hostile))
            assertFalse(error.message.orEmpty().contains("Первый ход"))
        }
        repeat(2) {
            assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("SPAN_1_2", "", hostile)) }
        }
        assertEquals(before, data.toString())
        assertEquals(PublicQuote(declarations("Первый ход.", "Второй ход.")), quotes.resolve(SceneOffer("SPAN_1_2", "", "")))
    }
}
