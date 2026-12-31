package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Public-record retrieval is deterministic without changing ordinary narrative sampling. */
internal class LocalStoryRequestSamplingTest {
    private val json = ObjectMapper()

    @Test
    fun gmQuestionWithPublicQuoteKeysUsesDeterministicSampling() {
        val context = json.readTree("""{"current":{"kind":"QUESTION"},"quoteKeys":["REPLY_1"]}""")

        assertEquals(0.0, LocalStoryRequest(StoryRole.GM, context).temperature)
    }

    @Test
    fun freeSceneKeepsNarrativeSamplingEvenWithQuoteKeys() {
        val context = json.readTree("""{"current":{"kind":"FREE"},"quoteKeys":["REPLY_1"]}""")

        assertEquals(0.35, LocalStoryRequest(StoryRole.GM, context).temperature)
    }

    @Test
    fun questionWithoutQuoteKeysKeepsNarrativeSampling() {
        for (input in listOf(
            """{"current":{"kind":"QUESTION"},"quoteKeys":[]}""",
            """{"current":{"kind":"QUESTION"}}""",
        )) {
            assertEquals(0.35, LocalStoryRequest(StoryRole.GM, json.readTree(input)).temperature, input)
        }
    }

    @Test
    fun questionQuoteKeysDoNotChangeOtherRolesSampling() {
        val context = json.readTree("""{"current":{"kind":"QUESTION"},"quoteKeys":["REPLY_1"]}""")
        val baseline = json.readTree("""{"current":{"kind":"QUESTION"}}""")

        StoryRole.entries.filter { it != StoryRole.GM }.forEach { role ->
            assertEquals(
                LocalStoryRequest(role, baseline).temperature,
                LocalStoryRequest(role, context).temperature,
                role.name,
            )
        }
        val opening = json.readTree(
            """{"current":{"kind":"QUESTION"},"quoteKeys":["REPLY_1"],"openingVariation":true}""",
        )
        assertEquals(0.82, LocalStoryRequest(StoryRole.ARCHITECT, opening).temperature)
        assertEquals(0.35, LocalStoryRequest(StoryRole.ARCHITECT, context).temperature)
        assertEquals(0.0, LocalStoryRequest(StoryRole.ACTIVITY, context).temperature)
    }
}
