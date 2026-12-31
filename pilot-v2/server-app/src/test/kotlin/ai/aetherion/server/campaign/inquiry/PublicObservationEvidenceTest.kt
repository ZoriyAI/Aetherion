package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Only selected, public, intact sentences can reach the table. */
internal class PublicObservationEvidenceTest {
    private val offer = SceneOffer("OBS_1_2", "Invented detail.", "")

    @Test
    fun selectedSentencesSurvivePromptMutationInAppendOrder() {
        val data = scene("EN")
        move(data, 1, "I knock.", "Rain falls. The gate opens.").withObject("/gm").put("development", "The bell rings.")
        move(data, 2, "I listen.", "The gate closes.")
        move(data, 3, "A secret.").withObject("/hero").put("kind", "QUESTION")
        move(data, 4, "Another scene.")
        val menu = PublicSceneQuotes.offer(data)
        data.putArray("publicChronology")
        val actual = menu.review(offer) {
            assertEquals(
                listOf("Rain falls.", "The gate opens.", "The bell rings.", "The gate closes."),
                it.values.map { line ->
                    line.substringAfter("] ")
                },
            )
            PublicOutcomeEvidence.decode("""{"evidence":["E4","E2","E3"]}""")
        }
        assertEquals(
            PublicQuote(
                "Declaration: Рита — «I knock.» GM records: “The gate opens.” “The bell rings.” “The gate closes.” " +
                    "Things may have changed since then.",
            ),
            actual,
        )
        for (bad in listOf(listOf("E2", "E2"), listOf("E5"), listOf("E0"))) {
            assertThrows(IllegalArgumentException::class.java) { menu.review(offer) { bad } }
        }
    }

    @Test
    fun invalidResponseCannotAppendAnAnswer() {
        for (bad in listOf("""{"evidence":[],"evidence":[]}""", """{"evidence":[]} {}""", """{"evidence":[7]}""")) {
            assertThrows(Exception::class.java) { PublicOutcomeEvidence.decode(bad) }
        }
    }

    @Test
    fun longHistoryIsNotSilentlyCut() {
        val data = scene("EN")
        move(data, 1, "I knock.", "a".repeat(400))
        move(data, 2, "I listen.", "b".repeat(350))
        val narrow = PublicQuote("Too much to quote in full. Which moment should I check?")
        assertEquals(narrow, PublicSceneQuotes.offer(data).review(offer) { listOf("E1", "E2") })
        move(data, 3, "I wait.", "Rain. ".repeat(49).trim())
        assertEquals(narrow, PublicSceneQuotes.offer(data).review(offer) { error("too many sentences") })
    }
}
