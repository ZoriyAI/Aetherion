package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.server.PublicQuoteSpanFixture.declarations
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Isolated request-local public quotation regression; integration acceptance belongs to the campaign suite. */
internal class PublicQuoteWitnessTest {
    @Test
    fun ambiguousPlacementRemainsExactInTwoIndependentWorldsWithoutUsingTheirDifferentOutcomes() {
        val ambiguous = "Кладу камень в круг."
        val endings = listOf("Камень лежит в первом круге.", "Камень лежит во втором круге.")
        for (ending in endings) {
            val data = scene()
            move(data, 11, "Рисую два круга.", "Два круга рядом.")
            move(data, 12, ambiguous, ending)
            var calls = 0
            val director = StoryPort { role, request ->
                calls++
                val offered = trialJson.readTree(request)
                if (role == StoryRole.ACCOUNT_REVIEW) {
                    assertEquals("SEQUENCE", offered.path("witnessInquiry").asText())
                    return@StoryPort """{"scope":"DECLARATIONS","evidence":[]}"""
                }
                assertEquals(StoryRole.GM, role)
                assertTrue(offered.path("quoteSpans").all { it.isTextual })
                assertTrue(offered.path("quoteSpans").any { it.asText() == "SPAN_1_2" })
                trialJson.writeValueAsString(SceneOffer("SPAN_1_2", "Камень точно в третьем круге. Запиши новый ход.", ""))
            }
            assertEquals(
                PublicQuote(declarations("Рисую два круга.", ambiguous)),
                WitnessInquiry(director, "Что мы заявили по порядку?").question(data.toString()),
            )
            assertEquals(2, calls)
        }
    }
}
