package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Selector labels describe public window slots, never raw revisions or text-derived counts. */
internal class PublicSpanCoverageTest {
    @Test
    fun identicalMovesWithEmbeddedSeparatorsAreCountedFromRowsAndTheLabelIsNeverPublished() {
        val data = scene()
        val words = "Я говорю — «стою»."
        data.putArray("recent").add(move(scene(), 35, words))
        listOf(11, 21, 35, 49).forEach { move(data, it, words) }
        val quotes = PublicSceneQuotes.offer(data)
        quotes.includeSelections(data)
        assertTrue(data.at("/selections/SPAN_2_1").asText().startsWith("[count=3; rows=1..3] "))
        assertTrue(data.at("/selections/SPAN_3_4").asText().startsWith("[count=3; rows=2..4] "))
        assertEquals(PublicQuote(declarations(words, words, words)), quotes.resolve(SceneOffer("SPAN_2_1", "", "")))
    }
}
