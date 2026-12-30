package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Request isolation and bounded repair evidence, separate from live semantic variation acceptance. */
internal class OpeningVariationTest : CampaignRuntimeFixture() {
    private val good = trialJson.writeValueAsString(
        Setting("Мыс", "Сава", "Найти карту неизвестного острова", "Ветер", "Спасти лодку", "Посетить сад"),
    )

    @Test
    fun newDraftsUseIndependentVariationAndCorrectionKeepsTheSameCurrentWorldContext() {
        val contexts = mutableListOf<JsonNode>()
        val model = StoryPort { _, context ->
            contexts.add(trialJson.readTree(context))
            if (contexts.size == 1) "{}" else good
        }
        val first = campaignDraft(group, model)
        campaignDraft(group, model)
        assertEquals(3, contexts.size)
        val variation = contexts.first().required("openingVariation")
        assertEquals(variation, contexts[1].required("openingVariation"))
        assertNotEquals(variation.path("nonce"), contexts.last().at("/openingVariation/nonce"))
        assertEquals(setOf("nonce", "focus", "perspective"), variation.fieldNames().asSequence().toSet())
        val axes = setOf("history", "socialTies", "needs", "place", "conflict", "agency")
        assertEquals(axes, variation.path("focus").map { it.asText() }.toSet())
        assertEquals(axes.size, variation.path("focus").size())
        assertTrue(contexts.all { it.path("premise").asText() == group.premise })
        assertFalse(contexts.last().has("editingDraft"))
        assertFalse(contexts.last().toString().contains("Сава"))
        assertFalse(trialJson.writeValueAsString(first).contains("openingVariation"))
        verifyEditKeepsFacts(first)
    }

    /** Editing an already proposed world supplies its facts instead of a fresh variation. */
    private fun verifyEditKeepsFacts(first: CampaignSessionV2) {
        val model = StoryPort { _, context ->
            val editing = trialJson.readTree(context)
            assertTrue(editing.has("editingDraft"))
            assertFalse(editing.has("openingVariation"))
            good
        }
        campaignDraft(group, model, first)
    }
}
