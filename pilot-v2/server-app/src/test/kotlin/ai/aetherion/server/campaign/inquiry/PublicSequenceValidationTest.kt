package ai.aetherion.server

import ai.aetherion.server.PublicOutcomeEvidence.Scope
import ai.aetherion.server.PublicOutcomeEvidence.Selection
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Closed selectors and frozen chronology reject gaps, stale handles and oversized quotations. */
internal class PublicSequenceValidationTest {
    private val span = SceneOffer("SPAN_1_2", "Invented action and result.", "")

    @Test
    fun gapsPrivateRowsAndStaleHandlesCannotBecomeSequenceEvidence() {
        val data = scene("EN")
        move(data, 1, "Earlier.", "Earlier result.")
        move(data, 2, "Secret question.", "Private answer.").withObject("/hero").put("kind", "QUESTION")
        move(data, 3, "I knock.", "The gate opens.")
        move(data, 4, "I listen.", "The bell rings.")
        data.putArray("recalled").addObject().apply {
            putObject("hero").put("kind", "FREE").put("seat", "p2").put("words", "Old recall.")
            putObject("gm").put("kind", "SCENE").put("reply", "Recall result.")
        }
        val quotes = PublicSceneQuotes.offer(data)
        // Recall owns handle 1; the valid span uses chronology handles 3 and 4 after the visible gap.
        for (key in listOf("SPAN_1_2", "SPAN_2_3", "SPAN_1_99", "SPAN_03_4")) {
            assertThrows(IllegalArgumentException::class.java) {
                quotes.reviewSequence(SceneOffer(key, "", "")) { error("Invalid span reached selection") }
            }
        }
        quotes.reviewSequence(SceneOffer("SPAN_3_4", "", "")) { reports ->
            assertEquals(listOf("[1.reply] The gate opens.", "[2.reply] The bell rings."), reports.values.toList())
            Selection(Scope.RESULTS, listOf("E1"))
        }
    }

    @Test
    fun closedResponseAndMenuValidationRejectMalformedOrInventedEvidence() {
        val malformed = listOf(
            """{"scope":"BOTH","evidence":[],"extra":true}""",
            """{"scope":"BOTH","scope":"RESULTS","evidence":[]}""",
            """{"scope":"BOTH","evidence":[]} {}""",
            """{"scope":"BOTH","evidence":[7]}""",
            """{"scope":"BOTH","evidence":null}""",
            """{"scope":null,"evidence":[]}""",
            """{"scope":"unknown","evidence":[]}""",
            """{"scope":"DECLARATIONS","evidence":["E1"]}""",
            """{"scope":"BOTH"}""",
        )
        malformed.forEach { raw -> assertThrows(Exception::class.java) { PublicOutcomeEvidence.decodeSequence(raw) } }
        val data = scene("EN")
        move(data, 1, "I knock.", "One. Two. Three.")
        move(data, 2, "I wait.", "Four. Five. Six.")
        val quotes = PublicSceneQuotes.offer(data)
        for (keys in listOf(listOf("E1", "E1"), listOf("E0"), listOf("E7"), (1..6).map { "E$it" })) {
            assertThrows(IllegalArgumentException::class.java) { quotes.reviewSequence(span) { Selection(Scope.RESULTS, keys) } }
        }
        assertThrows(IllegalArgumentException::class.java) {
            quotes.reviewSequence(span.copy(development = "Invented effect")) { error("Invalid span reached selection") }
        }
    }

    @Test
    fun completeQuotesFitExactlySixHundredCharactersOrAskToNarrowWithoutTruncating() {
        val data = scene("EN")
        val prefix = "GM records in order: "
        val exact = "x".repeat(PUBLIC_LINE_LIMIT - prefix.length - 2)
        move(data, 1, "I knock.", exact)
        move(data, 2, "I wait.", "Done.")
        val quotes = PublicSceneQuotes.offer(data)
        val result = quotes.reviewSequence(span) { Selection(Scope.RESULTS, listOf("E1")) } as PublicQuote
        assertEquals(PUBLIC_LINE_LIMIT, result.text.length)
        assertEquals(prefix + "“$exact”", result.text)
        assertEquals(
            PublicQuote("Too much to quote in full. Which moment should I check?"),
            quotes.reviewSequence(span) { Selection(Scope.BOTH, listOf("E1")) },
        )
        val many = scene("EN")
        move(many, 1, "I knock.", "Rain. ".repeat(49).trim())
        move(many, 2, "I wait.", "Done.")
        assertEquals(
            PublicQuote("Too much to quote in full. Which moment should I check?"),
            PublicSceneQuotes.offer(many).reviewSequence(span) { Selection(Scope.RESULTS, emptyList()) },
        )
        assertEquals(
            PublicSceneQuotes.offer(many).resolve(span),
            PublicSceneQuotes.offer(many).reviewSequence(span) { Selection(Scope.DECLARATIONS, emptyList()) },
        )
    }
}
