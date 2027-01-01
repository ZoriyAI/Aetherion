package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** A correction stays within the rejected unsaved world, with or without roster extraction. */
internal class OpeningSpellingRepairTest : CampaignRuntimeFixture() {
    private val draft get() = trialJson.valueToTree<ObjectNode>(
        Setting("Каналы", "Сава", "Починить лодку", "Утро", "Проверить мост", "Посетить рынок"),
    )
    private val bad get() = draft.put("place", "Кaналы").put("opening", "Видны Кaналы")
    private val contexts = mutableListOf<ObjectNode>()

    private fun generate(first: ObjectNode, second: ObjectNode, roster: Boolean = false): CampaignSessionV2 {
        val model = StoryPort { _, raw ->
            contexts.add(trialJson.readTree(raw) as ObjectNode)
            if (contexts.size == 1) first.toString() else second.toString()
        }
        val extractor = StoryPort { _, _ -> """{"countText":null,"residents":[],"explicitCount":null,"openingAnchors":[]}""" }
        return campaignDraft(group, if (roster) OpeningRosterDirector(extractor, model) else model)
    }

    @Test
    fun repeatedFaultIsCorrectedTogetherWithoutRedrawingResidents() {
        val result = generate(bad, draft.put("opening", "Видны Каналы"), true)
        assertEquals("Каналы", result.base.story.world.place)
        assertFalse(contexts.first().has("openingSpellingRepair"))
        val repair = contexts.last().path("openingSpellingRepair")
        assertEquals(bad, repair.path("draft"))
        assertEquals(setOf("place", "opening"), repair.path("fields").map { it.asText() }.toSet())
        assertEquals(contexts.first().path("openingVariation"), contexts.last().path("openingVariation"))
    }

    @Test
    fun repairSupplementaryAndGreekLettersInOneRetryWithTheSameWorld() {
        val proposal = draft.put("place", "К𝐚налы").put("person", "Сαва")
        val result = generate(proposal, draft, true)
        assertEquals(2, contexts.size)
        val repair = contexts.last().path("openingSpellingRepair")
        assertEquals(proposal, repair.path("draft"))
        assertEquals(listOf("place", "person"), repair.path("fields").map { it.asText() })
        assertEquals(contexts.first().path("openingVariation"), contexts.last().path("openingVariation"))
        assertEquals("Каналы", result.base.story.world.place)
        assertEquals("Сава", result.base.story.world.person)
    }

    @Test
    fun theProviderCannotReplaceAnAuthorizedWordInTheSameField() {
        val party = group.copy(premise = "Идём через Кaналы")
        val proposed = draft.put("place", "Кaналы у Лαды").put("opening", "Кaналы у Лαды.")
        fun repairWith(place: String, opening: String): CampaignSessionV2 {
            contexts.clear()
            return campaignDraft(
                party,
                StoryPort { _, raw ->
                    contexts.add(trialJson.readTree(raw) as ObjectNode)
                    if (contexts.size == 1) proposed.toString() else draft.put("place", place).put("opening", opening).toString()
                },
            )
        }
        assertEquals("Кaналы у Лады", repairWith("Кaналы у Лады", "Кaналы у Лады.").base.story.world.place)
        for (field in listOf("place", "opening")) {
            assertEquals(listOf("Лαды"), contexts.last().at("/openingSpellingRepair/words/$field").map { it.asText() })
        }
        val failure = assertThrows(StorageFailure.Unavailable::class.java) { repairWith("Кaналы у Лады", "Каналы у Лады.") }
        assertEquals("SPELLING_REPAIR_CHANGED_FACTS", (failure.cause as InvalidCampaignDraft).reason)
        assertEquals(2, contexts.size)
    }

    @Test
    fun changedFactOrInvalidCorrectionCannotPassTheSecondAttempt() {
        for ((proposal, reason) in listOf(
            draft.put("place", "Гавань").put("opening", "Видны Каналы") to "SPELLING_REPAIR_CHANGED_FACTS",
            draft.put("person", "Другой") to "SPELLING_REPAIR_CHANGED_FACTS",
            bad to "MIXED_WORD:place",
            draft.put("opening", "Купить лодку за 300 золотых") to "UNSUPPORTED_PRICE",
        )) {
            contexts.clear()
            val failure = assertThrows(StorageFailure.Unavailable::class.java) { generate(bad, proposal) }
            assertEquals(reason, (failure.cause as InvalidCampaignDraft).reason)
            assertEquals(2, contexts.size)
        }
    }

    @Test
    fun anotherFaultMustStillAllowFullRegeneration() {
        generate(bad.put("need", "Купить лодку за 300 золотых"), draft)
        assertFalse(contexts.last().has("openingSpellingRepair"))
        assertEquals("UNSUPPORTED_PRICE", contexts.last().path("validationError").asText())
    }
}
