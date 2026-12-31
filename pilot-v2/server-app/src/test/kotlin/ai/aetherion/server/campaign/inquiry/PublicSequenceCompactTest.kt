package ai.aetherion.server

import ai.aetherion.server.PublicOutcomeEvidence.Scope
import ai.aetherion.server.PublicOutcomeEvidence.Selection
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** An oversized answer may retry once. Each quote must belong to the exact original public span. */
internal class PublicSequenceCompactTest {
    private val span = SceneOffer("SPAN_1_2", "", "")
    private val selection = Selection(Scope.BOTH, listOf("E1", "E2", "E3", "E4"))

    private fun menu(): PublicSceneQuotes {
        val data = scene("EN")
        move(data, 1, "I knock.", "The gate opens. " + "A".repeat(300))
        move(data, 2, "I ask.", "Nobody replies. " + "B".repeat(300))
        move(data, 3, "I leave.", "A late answer.")
        return PublicSceneQuotes.offer(data)
    }

    @Test
    fun secondPassCannotReachLaterTurnsOrMutateDeclarations() {
        val attempts = mutableListOf<Map<String, String>>()
        val reply = menu().reviewSequence(span, {
            attempts.add(it)
            listOf("E3", "E1")
        }) {
            attempts.add(it)
            selection
        }
        assertEquals(2, attempts.size)
        assertEquals(attempts.first(), attempts.last())
        assertEquals(
            PublicQuote("Declaration → record: Рита — «I knock.» → “The gate opens.” Рита — «I ask.» → “Nobody replies.”"),
            reply,
        )
        assertThrows(IllegalArgumentException::class.java) {
            menu().reviewSequence(span, { listOf("E1", "E5") }) { selection }
        }
    }

    @Test
    fun incompleteOrStillLongResponseNarrowsOnce() {
        for (retry in listOf(listOf("E1"), listOf("E2", "E4"))) {
            var retries = 0
            val result = menu().reviewSequence(span, {
                retries++
                retry
            }) { selection }
            assertEquals(1, retries)
            assertEquals(PublicQuote("Too much to quote in full. Which moment should I check?"), result)
        }
    }
}
