package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Bounded model repairs retain draft facts and stay isolated between requests. */
internal class OpeningAnchorRepairTest {
    private val emptyRoster = """{"explicitCount":null,"countText":null,"residents":[]}"""
    private val premise = "Первая встреча среди каналов и подвесных садов. Придумай жителей. Без обязательного боя."

    private fun scene(text: String = premise) = trialJson.createObjectNode().put("premise", text)
        .put("sceneResidents", true).put("residentRoles", true).apply { putArray("heroes") }

    private fun answer(vararg quotes: String): String =
        trialJson.readTree(emptyRoster).deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
            .apply { set<JsonNode>("openingAnchors", trialJson.valueToTree(quotes.toList())) }.toString()

    @Test
    fun anchorRetryReceivesOnlyMissingFeaturesAndFreezesOtherDraftFields() {
        val requests = mutableListOf<JsonNode>()
        val first = trialJson.readTree(
            """{"place":"Каналы","opening":"Тихое утро","person":"Лина","personRole":"Мастер","need":"Починить лодку"}""",
        )
        val model = StoryPort { _, raw ->
            val request = trialJson.readTree(raw).also(requests::add)
            if (requests.size == 1) {
                first.toString()
            } else {
                assertEquals(listOf("подвесных садов"), request.at("/openingAnchorRepair/missingAnchors").map { it.asText() })
                assertEquals(first, request.at("/openingAnchorRepair/draft"))
                first.deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>().put(
                    "opening",
                    "Над каналами висят подвесные сады",
                ).toString()
            }
        }
        val director = OpeningRosterDirector(StoryPort { _, _ -> answer("каналов", "подвесных садов") }, model)
        val result = ArchitectGeneration(director, DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
        assertEquals("Лина", result.path("person").asText())
        assertEquals(2, requests.size)
        assertFalse(requests.first().has("openingAnchorRepair"))
    }

    @Test
    fun anchorRetryCannotChangeUnaffectedDraftFactsEvenWhenFeatureWasRepaired() {
        var calls = 0
        val director = OpeningRosterDirector(
            StoryPort { _, _ -> answer("подвесных садов") },
            StoryPort { _, _ ->
                calls++
                if (calls == 1) {
                    """{"place":"Каналы","opening":"Утро","person":"Лина","need":"Починить лодку"}"""
                } else {
                    """{"place":"Каналы","opening":"Подвесные сады","person":"Рен","need":"Починить лодку"}"""
                }
            },
        )
        val failure = assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) {
            ArchitectGeneration(director, DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
        }
        assertEquals("OPENING_REPAIR_CHANGED_FACTS", (failure.cause as InvalidCampaignDraft).reason)
        assertEquals(2, calls)
    }

    @Test
    fun exhaustedAnchorRetryAndLaterFreshInvocationDoNotReusePriorWorld() {
        var extractions = 0
        var calls = 0
        val director = OpeningRosterDirector(
            StoryPort { _, _ ->
                extractions++
                answer("подвесных садов")
            },
            StoryPort { _, raw ->
                calls++
                val request = trialJson.readTree(raw)
                if (calls == 3) {
                    assertFalse(request.has("openingAnchorRepair"))
                    """{"place":"Подвесные сады","opening":"Утро"}"""
                } else {
                    """{"place":"Каналы","opening":"Утро"}"""
                }
            },
        )
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) {
            ArchitectGeneration(director, DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
        }
        ArchitectGeneration(director, DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
        assertEquals(2, extractions)
        assertEquals(3, calls)
    }

    @Test
    fun nonObjectDraftRemainsRegenerableWithoutCastFailure() {
        for (invalid in listOf("[]", "null")) {
            var calls = 0
            val director = OpeningRosterDirector(
                StoryPort { _, _ -> answer("подвесных садов") },
                StoryPort { _, _ ->
                    calls++
                    if (calls == 1) invalid else """{"place":"Подвесные сады","opening":"Утро"}"""
                },
            )
            ArchitectGeneration(director, DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
            assertEquals(2, calls)
        }
    }
}
