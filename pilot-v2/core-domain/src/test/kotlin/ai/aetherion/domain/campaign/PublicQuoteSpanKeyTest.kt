package ai.aetherion.domain

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PublicQuoteSpanKeyTest {
    @Test
    fun endpointsAreHandlesAndNeverSortedByMenuIndex() {
        for (first in 1..PublicQuoteKey.MAX_INDEX) {
            for (last in (1..PublicQuoteKey.MAX_INDEX).filterNot { it == first }) {
                val key = PublicQuoteSpanKey(first, last)
                assertEquals("SPAN_${first}_$last", key.encode())
                assertEquals(key, PublicQuoteSpanKey.parse(key.encode()))
            }
        }
    }

    @Test
    fun aliasesAndSingleMoveSpansAreRejected() {
        for (suffix in listOf("", "1", "1_1", "01_2", "2_03", "0_1", "1_100", "2_٣", "2_3_", "2__3", "1_2\n", "1_+2")) {
            val raw = "SPAN_$suffix"
            assertTrue(PublicQuoteSpanKey.isReserved(raw))
            assertNull(PublicQuoteSpanKey.parse(raw), raw)
        }
        for (raw in listOf("SPAN", "span_1_2", "WORDS_1", "ANSWER", " SPAN_1_2")) {
            assertFalse(PublicQuoteSpanKey.isReserved(raw))
            assertNull(PublicQuoteSpanKey.parse(raw))
        }
        for ((first, last) in listOf(0 to 1, 1 to 100, 3 to 3)) {
            assertThrows(IllegalArgumentException::class.java) { PublicQuoteSpanKey(first, last) }
        }
    }
}
