package ai.aetherion.domain

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PublicQuoteKeyTest {
    @Test
    fun `all canonical keys round trip without changing protocol`() {
        for (kind in PublicQuoteKind.entries) {
            for (index in 1..PublicQuoteKey.MAX_INDEX) {
                val key = PublicQuoteKey(kind, index)
                assertEquals("${kind.name}_$index", key.encode())
                assertEquals(key, PublicQuoteKey.parse(key.encode()))
                assertTrue(PublicQuoteKey.isReserved(key.encode()))
            }
        }
    }

    @Test
    fun `malformed reserved keys cannot select a quotation`() {
        val suffixes = listOf("", "0", "00", "01", "100", "-1", "+1", "1x", "1_2", "1\n", " 1", "1 ", "١", "１")
        for (kind in PublicQuoteKind.entries) {
            for (suffix in suffixes) {
                val raw = "${kind.name}_$suffix"
                assertNull(PublicQuoteKey.parse(raw), raw)
                assertTrue(PublicQuoteKey.isReserved(raw), raw)
            }
        }
    }

    @Test
    fun `unrelated tokens and noncanonical prefixes are not quotation keys`() {
        for (raw in listOf("", "ANSWER", "WORDS", "words_1", " REPLY_1", "XRECAP_1", "REPLYX_1", "WORDS\u0000_1")) {
            assertNull(PublicQuoteKey.parse(raw), raw)
            assertFalse(PublicQuoteKey.isReserved(raw), raw)
        }
    }

    @Test
    fun `constructors and copies preserve the index invariant`() {
        val key = PublicQuoteKey(PublicQuoteKind.WORDS, 1)
        for (index in listOf(Int.MIN_VALUE, -1, 0, 100, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { PublicQuoteKey(PublicQuoteKind.RECAP, index) }
            assertThrows(IllegalArgumentException::class.java) { key.copy(index = index) }
        }
    }
}
