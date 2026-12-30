package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Literal provenance and modest inflection checks; live interpretation remains a separate gate. */
internal class OpeningAnchorsTest {
    private val emptyRoster = """{"explicitCount":null,"countText":null,"residents":[]}"""
    private val premise = "Первая встреча среди каналов и подвесных садов. Придумай жителей. Без обязательного боя."

    private fun scene(text: String = premise) = trialJson.createObjectNode().put("premise", text)
        .put("sceneResidents", true).put("residentRoles", true).apply { putArray("heroes") }

    private fun answer(vararg quotes: String): String =
        trialJson.readTree(emptyRoster).deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
            .apply { set<JsonNode>("openingAnchors", trialJson.valueToTree(quotes.toList())) }.toString()

    @Test
    fun nominativeDescriptionInPremiseCanAppearInPrepositionalCaseInScene() {
        val quote = "мирный город каналов и подвесных садов"
        val anchors = OpeningAnchors(listOf(quote), "Наш мир — $quote.")
        anchors.verify(trialJson.createObjectNode().put("place", "Пристань в мирном городе каналов и подвесных садов"))
        assertThrows(InvalidCampaignDraft::class.java) {
            anchors.verify(trialJson.createObjectNode().put("place", "Пристань в мирном городе каналов и водяных мельниц"))
        }
    }

    @Test
    fun omittedLegacyFieldDoesNotImposeAnchorsAndEditDoesNotRequestThem() {
        val original = scene()
        val legacy = OpeningRoster.extract(
            original,
            StoryPort { _, raw ->
                assertTrue(trialJson.readTree(raw).path("openingAnchorsQuery").asBoolean())
                emptyRoster
            },
        )
        assertEquals(original, trialJson.readTree(legacy.constrain(original.deepCopy())))
        legacy.verify("{}")
        val editing = scene().apply { putObject("editingDraft").putArray("people") }
        OpeningRoster.extract(
            editing,
            StoryPort { _, raw ->
                assertFalse(trialJson.readTree(raw).has("openingAnchorsQuery"))
                emptyRoster.replaceFirst("{", """{"keepExisting":true,""")
            },
        )
    }

    @Test
    fun missingAnchorRepairsWithinOneExtractedPlanAndKeepsTheSameSceneConstraints() {
        var extractions = 0
        val requests = mutableListOf<JsonNode>()
        val extractor = StoryPort { _, _ ->
            extractions++
            answer("каналов", "подвесных садов")
        }
        val model = StoryPort { _, raw ->
            requests.add(trialJson.readTree(raw))
            if (requests.size == 1) {
                """{"place":"Каналы","opening":"Тихое утро"}"""
            } else {
                """{"place":"Каналы и подвесные сады","opening":"Тихое утро"}"""
            }
        }
        ArchitectGeneration(OpeningRosterDirector(extractor, model), DraftAudit.NONE).validated(scene()) { trialJson.readTree(it) }
        assertEquals(1, extractions)
        assertEquals(2, requests.size)
        assertEquals(requests.first().path("openingAnchors"), requests.last().path("openingAnchors"))
        assertEquals("OPENING_ANCHOR_MISSING", requests.last().path("validationError").asText())
    }

    @Test
    fun russianCasesAndEnglishPluralsPassButOmissionNegationAndFutureTasksDoNot() {
        val ru = OpeningAnchors(listOf("каналов", "подвесных садов"), premise)
        ru.verify(trialJson.readTree("""{"place":"Над каналами видны подвесные сады","opening":"Утро"}"""))
        val en = OpeningAnchors(listOf("stone arch", "city"), "We begin beside a stone arch in the city.")
        en.verify(trialJson.readTree("""{"place":"Stone arches connect cities","opening":"Morning"}"""))
        for (raw in listOf(
            """{"place":"Каналы","opening":"Сады","side":"Посетить подвесные сады"}""",
            """{"place":"Каналы","opening":"Нет подвесных садов"}""",
            """{"place":"Каналы","opening":"Садовник стоит рядом"}""",
        )) {
            assertEquals(
                "OPENING_ANCHOR_MISSING",
                assertThrows(InvalidCampaignDraft::class.java) {
                    ru.verify(trialJson.readTree(raw))
                }.reason,
            )
        }
    }

    @Test
    fun anUnrelatedNegativeClauseDoesNotEraseTheFeature() {
        val arches = OpeningAnchors(listOf("каменные арки"), "Здесь каменные арки, нет стражи.")
        arches.verify(trialJson.createObjectNode().put("opening", "Каменные арки стоят над каналом, здесь нет стражи."))
        assertThrows(InvalidCampaignDraft::class.java) {
            arches.verify(trialJson.createObjectNode().put("opening", "Здесь не каменные арки, а деревянные."))
        }
    }

    @Test
    fun unsupportedLiteralClaimsCannotBecomeConstraints() {
        for (quotes in listOf(
            listOf("каналов", "каналов"),
            listOf("морских башен"),
            listOf("Без обязательного боя"),
            listOf("Придумай жителей"),
            listOf("сад"),
            listOf("каналов", "подвесных садов", "жителей", "боя"),
        )) {
            assertThrows(InvalidCampaignDraft::class.java) {
                OpeningRoster.extract(scene(), StoryPort { _, _ -> answer(*quotes.toTypedArray()) })
            }
        }
        assertThrows(InvalidCampaignDraft::class.java) { OpeningAnchors(listOf("каналов"), "Здесь нет каналов.") }
        OpeningAnchors(listOf("подвесных садов"), "Без магии, среди подвесных садов.")
    }
}
