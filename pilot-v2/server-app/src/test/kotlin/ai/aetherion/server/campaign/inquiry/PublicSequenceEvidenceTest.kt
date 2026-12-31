package ai.aetherion.server

import ai.aetherion.server.PublicOutcomeEvidence.Scope
import ai.aetherion.server.PublicOutcomeEvidence.Selection
import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Sequence review freezes public evidence and separates declared intentions from confirmed results. */
internal class PublicSequenceEvidenceTest {
    private val span = SceneOffer("SPAN_1_2", "Invented action and result.", "")

    @Test
    fun exactSpanStopsBeforeLaterPublicMovesAndSurvivesPromptMutation() {
        val data = scene("EN")
        move(data, 10, "I knock.", "The gate opens.")
        move(data, 12, "I listen.", "The bell rings.").withObject("/gm").put("development", "The guard waves.")
        move(data, 13, "I wait.", "The gate closes.")
        val quotes = PublicSceneQuotes.offer(data)
        data.putArray("publicChronology")
        (data.at("/group/heroes/0") as com.fasterxml.jackson.databind.node.ObjectNode).put("character", "Changed name")
        val result = quotes.reviewSequence(span) { reports ->
            assertEquals(
                mapOf("E1" to "[1.reply] The gate opens.", "E2" to "[2.reply] The bell rings.", "E3" to "[2.development] The guard waves."),
                reports,
            )
            Selection(Scope.BOTH, listOf("E3", "E1", "E2"))
        }
        assertEquals(
            PublicQuote(
                "Declaration → record: Рита — «I knock.» → “The gate opens.” " +
                    "Рита — «I listen.» → “The bell rings.” “The guard waves.”",
            ),
            result,
        )
    }

    @Test
    fun resultsRemainObservationsAndMissingActionsAreNeverFilledIn() {
        val data = scene("EN")
        move(data, 1, "I try to open the gate.", "Rain falls.")
        move(data, 2, "I try to cross.", "The gate remains shut.")
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals(
            PublicQuote("GM records in order: “Rain falls.” “The gate remains shut.”"),
            quotes.reviewSequence(span) { Selection(Scope.RESULTS, listOf("E2", "E1")) },
        )
        val both = quotes.reviewSequence(span) { Selection(Scope.BOTH, listOf("E1")) } as PublicQuote
        assertEquals(
            PublicQuote(
                "Declaration → record: Рита — «I try to open the gate.» → “Rain falls.” " +
                    "Рита — «I try to cross.» → unconfirmed",
            ),
            both,
        )
        assertTrue(both.text.contains("I try to open"))
        assertEquals(
            PublicQuote(declarations("I try to open the gate.", "I try to cross.", english = true)),
            quotes.reviewSequence(span) { Selection(Scope.DECLARATIONS, emptyList()) },
        )
    }

    @Test
    fun unknownResultsAreLocalizedAndDeclarationsRequireNoEvidence() {
        for (locale in listOf("EN", "RU")) {
            val data = scene(locale)
            move(data, 1, "I try.")
            move(data, 2, "I wait.")
            val quotes = PublicSceneQuotes.offer(data)
            val mixed = quotes.reviewSequence(span) { Selection(Scope.BOTH, emptyList()) } as PublicQuote
            assertTrue("I try." in mixed.text && "I wait." in mixed.text)
            assertTrue((if (locale == "EN") "unconfirmed" else "нет подтверждения") in mixed.text)
            run {
                assertEquals(
                    PublicQuote(
                        if (locale ==
                            "EN"
                        ) {
                            "I could not confirm the result from the records."
                        } else {
                            "Не удалось подтвердить результат по записям."
                        },
                    ),
                    quotes.reviewSequence(span) { Selection(Scope.RESULTS, emptyList()) },
                )
            }
            assertThrows(IllegalArgumentException::class.java) {
                quotes.reviewSequence(span) { Selection(Scope.DECLARATIONS, listOf("E1")) }
            }
        }
    }
}
