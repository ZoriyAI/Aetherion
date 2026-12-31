package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Request-level spelling repairs keep the full negotiated scene and authoritative resident slots. */
internal class LocalOpeningSpellingStoryTest : OpeningSpellingFixture() {
    @Test
    fun repairRetainsEveryOtherFieldAndKeepsLocalePatternsForOnlyTheAffectedFields() {
        for (locale in listOf("RU", "EN")) {
            val baseline = context(locale)
            val data = repair(baseline)
            val captured = request(StoryRole.ARCHITECT, data)
            val shape = schema(captured)
            assertEquals(schema(request(StoryRole.ARCHITECT, baseline)).path("required"), shape.path("required"))
            assertRepairFields(shape, data, locale)
            val guide = instruction(captured)
            val terms = listOf("openingSpellingRepair", "согласование", "полный JSON", "не patch", "RU", "EN", "дословно")
            for (term in terms) {
                assertTrue(term in guide, term)
            }
            assertEquals(data, json.readTree(captured.at("/messages/1/content").asText()))
        }
    }

    @Test
    fun rosterAuthorityWinsEvenWhenItsFieldIsListedForRepairAndPriorDraftDisagrees() {
        val data = repair(context("RU"))
        data.put("validationError", "MIXED_WORD:personRole")
        data.withObject("/openingSpellingRepair").putArray("fields").add("personRole")
        data.putObject("openingRoster").put("personRole", "Лодочник").put("secondPerson", "")
        val shape = schema(request(StoryRole.ARCHITECT, data))
        assertEquals(listOf("Лодочник"), shape.at("/properties/personRole/enum").map { it.asText() })
        assertEquals(listOf(""), shape.at("/properties/secondPerson/enum").map { it.asText() })
        assertEquals(listOf("original-place"), shape.at("/properties/place/enum").map { it.asText() })
    }

    @Test
    fun repairWorksForEditsAndNonPlaceErrorsWithoutRequiringVariation() {
        val data = repair(context("EN"))
        data.putObject("editingDraft")
        data.put("validationError", "MIXED_WORD:need")
        data.withObject("/openingSpellingRepair").putArray("fields").add("need")
        val captured = request(StoryRole.ARCHITECT, data)
        assertFalse(schema(captured).at("/properties/need").has("enum"))
        assertEquals(listOf("original-place"), schema(captured).at("/properties/place/enum").map { it.asText() })
        assertTrue("openingSpellingRepair" in instruction(captured))
    }

    @Test
    fun unrelatedModesAndIncompleteOrMismatchedRepairKeepNormalSchemaAndPrompt() {
        val data = repair(context("EN"))
        val cases = listOf(
            data.deepCopy().put("validationError", "OPENING_ANCHOR_MISSING"),
            data.deepCopy().put("validationError", "MIXED_WORD:need"),
            data.deepCopy().apply { withObject("/openingSpellingRepair/draft").remove("need") },
            data.deepCopy().put("openingRosterQuery", true),
            data.deepCopy().put("localPassage", true),
            data.deepCopy().put("placeReturn", true),
        )
        for (candidate in cases) {
            val normal = candidate.deepCopy().apply { remove("openingSpellingRepair") }
            val captured = request(StoryRole.ARCHITECT, candidate)
            assertEquals(schema(request(StoryRole.ARCHITECT, normal)), schema(captured))
            assertFalse("openingSpellingRepair" in instruction(captured))
        }
        assertFalse("openingSpellingRepair" in instruction(request(StoryRole.GM, data)))
    }

    private fun assertRepairFields(shape: JsonNode, data: ObjectNode, locale: String) {
        val alphabet = if (locale == "RU") "А-Я" else "A-Z"
        for (field in shape.path("required").map { it.asText() }) {
            val rule = shape.path("properties").path(field)
            if (field in listOf("place", "opening")) {
                assertFalse(rule.has("enum"), field)
                assertTrue(rule.has("pattern"), field)
                assertTrue(alphabet in rule.path("pattern").asText())
            } else {
                assertEquals(
                    listOf(data.at("/openingSpellingRepair/draft").path(field).asText()),
                    rule.path("enum").map { it.asText() },
                    field,
                )
            }
        }
    }
}

/** Schema constraints for names and places use the same correction request fixture. */
internal class OpeningNamePatternTest : OpeningSpellingFixture() {
    @Test
    fun absentWorldTermsOnlyConstrainsCorrectionWhenPremiseUsesOneSupportedAlphabet() {
        val data = repair(context("RU")).put("validationError", "MIXED_WORD:secondPerson")
        data.remove("worldTerms")
        data.withObject("/openingSpellingRepair").putArray("fields").add("secondPerson")
        fun pattern(premise: String) = schema(request(StoryRole.ARCHITECT, data.put("premise", premise)))
            .at("/properties/secondPerson/pattern").asText("")
        assertTrue("А-Я" in pattern("Мастерские у речного канала."))
        assertTrue("A-Z" in pattern("Waterside workshops."))
        assertEquals("", pattern("Река River"))
        assertEquals("", pattern("123"))
    }

    @Test
    fun singleForeignLetterDoesNotPermitRenamingTheResident() {
        val data = repair(context("RU")).put("validationError", "MIXED_WORD:secondPerson")
        val repair = data.withObject("/openingSpellingRepair")
        repair.putArray("fields").add("secondPerson")
        repair.withObject("/draft").put("secondPerson", "Лaда")
        val rule = schema(request(StoryRole.ARCHITECT, data)).at("/properties/secondPerson")
        val allowed = Regex(rule.path("pattern").asText())
        assertTrue(allowed.matches("Лада"))
        assertFalse(allowed.matches("Ладка"))
        assertFalse(allowed.matches("Лaда"))
        assertFalse(allowed.matches("Мира"))
    }

    @Test
    fun singleWordPlaceCannotBeReplacedByThePremise() {
        val data = repair(context("RU"))
        data.withObject("/openingSpellingRepair/draft").put("place", "Кaналы")
        val pattern = schema(request(StoryRole.ARCHITECT, data)).at("/properties/place/pattern")
        val allowed = Regex(pattern.asText())
        assertTrue(allowed.matches("Каналы"))
        assertFalse(allowed.matches("Кaналы"))
        assertFalse(allowed.matches("Речной причал"))
    }
}

/** Builds the rejected proposal shared by ordinary and name-specific schema tests. */
internal open class OpeningSpellingFixture : ResidentRolesRequestFixture() {
    protected fun context(locale: String): ObjectNode = json.createObjectNode().apply {
        put("sceneResidents", true)
        put("residentRoles", true)
        put("placeMemory", true)
        putObject("worldTerms").put("locale", locale)
    }

    protected fun repair(data: ObjectNode): ObjectNode {
        val result = data.deepCopy().put("validationError", "MIXED_WORD:place")
        val repair = result.putObject("openingSpellingRepair")
        repair.putArray("fields").add("place").add("opening")
        val draft = repair.putObject("draft")
        LocalStorySchema.fields(StoryRole.ARCHITECT, data).forEach { draft.put(it, "original-$it") }
        draft.put("thirdPerson", "")
        return result
    }
}
