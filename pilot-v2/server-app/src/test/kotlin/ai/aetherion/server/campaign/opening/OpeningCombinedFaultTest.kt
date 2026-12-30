package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Full draft validation decides whether an anchor-only repair may freeze prior proposed facts. */
internal class OpeningCombinedFaultTest : CampaignRuntimeFixture() {
    private val company get() = group.copy(premise = "Первая встреча среди подвесных садов.")
    private val accepted get() = trialJson.valueToTree<ObjectNode>(
        Setting("Каналы", "Сава", "Починить лодку", "Утро", "Проверить мост", "Посетить рынок"),
    )
    private val contexts = mutableListOf<JsonNode>()
    private val extractor = StoryPort { _, _ ->
        """{"countText":null,"residents":[],"explicitCount":null,"openingAnchors":["подвесных садов"]}"""
    }

    @Test
    fun twoPlayerOpeningWithMissingAnchorAndDuplicateOpportunityCanRepairBothWithinTwoAttempts() {
        val first = accepted.put("side", "Проверить мост")
        val repaired = accepted.put("opening", "Рядом видны подвесные сады")
        val model = StoryPort { role, raw ->
            assertEquals(StoryRole.ARCHITECT, role)
            val context = trialJson.readTree(raw).also(contexts::add)
            if (contexts.size == 1) {
                first.toString()
            } else {
                assertEquals("DUPLICATE_OPPORTUNITY", context.path("validationError").asText())
                assertFalse(context.has("openingAnchorRepair"))
                repaired.toString()
            }
        }
        val result = campaignDraft(company, OpeningRosterDirector(extractor, model))
        assertEquals(2, result.base.story.group.heroes.size)
        assertEquals("Посетить рынок", result.base.story.world.side)
        assertEquals(2, contexts.size)
    }

    @Test
    fun anchorOnlyFailureStillForbidsChangingAnOtherwiseValidOpportunity() {
        val first = accepted
        val changed = accepted.put("opening", "Рядом видны подвесные сады").put("side", "Уйти за реку")
        val model = StoryPort { _, raw ->
            contexts.add(trialJson.readTree(raw))
            if (contexts.size == 1) first.toString() else changed.toString()
        }
        val failure = assertThrows(StorageFailure.Unavailable::class.java) {
            campaignDraft(company, OpeningRosterDirector(extractor, model))
        }
        assertEquals("OPENING_REPAIR_CHANGED_FACTS", (failure.cause as InvalidCampaignDraft).reason)
        assertEquals(2, contexts.size)
        useStore { assertNull(it.load(base)) }
    }
}
