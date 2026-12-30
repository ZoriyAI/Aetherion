package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** HTTP schema order is generation guidance, not proof of the live model's prose consistency. */
internal class LocalStoryDraftOrderTest : ResidentRolesRequestFixture() {
    @Test
    fun `full scene emits complete identities before opening while preserving exact cast constraints`() {
        for (locale in listOf("RU", "EN")) {
            for (history in listOf(false, true)) {
                verifyCast(locale, history)
            }
        }
    }

    /** Check one negotiated full-scene contract without mixing case iteration with assertions. */
    private fun verifyCast(locale: String, history: Boolean) {
        val context = json.readTree(
            """{"sceneResidents":true,"residentRoles":true,"placeMemory":$history,
            "worldTerms":{"locale":"$locale"},"openingRosterSize":2,
            "openingRoster":{"person":"Ari","personRole":"${if (locale == "RU") "Мастер" else "Maker"}",
            "secondRole":"${if (locale == "RU") "Мастер" else "Maker"}",
            "thirdPerson":"","thirdRole":"","thirdNeed":""}}""",
        )
        val shape = schema(request(StoryRole.ARCHITECT, context))
        val expected = fullScene + if (history) LocalPlaceHistoryStory.PAST_FIELDS else emptyList()
        assertEquals(expected, shape.required("required").map { it.asText() })
        assertEquals(expected, shape.required("properties").fieldNames().asSequence().toList())
        assertEquals(expected.size, expected.distinct().size)
        context.required("openingRoster").fields().forEach { (field, value) ->
            assertEquals(listOf(value.asText()), shape.at("/properties/$field/enum").map { it.asText() })
        }
        assertTrue(shape.at("/properties/secondPerson/enum").isMissingNode)
    }

    @Test
    fun `full scene ordering cannot alter extraction legacy passage service return tools or other roles`() {
        val contexts = listOf(
            "{}", """{"residentRoles":true}""", """{"sceneResidents":true}""",
            """{"sceneResidents":"true","residentRoles":true}""",
            """{"sceneResidents":true,"residentRoles":false}""",
            """{"sceneResidents":true,"residentRoles":"true"}""",
            """{"sceneResidents":true,"residentRoles":true,"localPassage":true}""",
            """{"sceneResidents":true,"residentRoles":true,"placeReturn":true}""",
            """{"sceneResidents":true,"residentRoles":true,"serviceInquiry":true}""",
            """{"sceneResidents":true,"residentRoles":true,"knowledgeMenu":["ONE"]}""",
            """{"sceneResidents":true,"residentRoles":true,"openingRosterQuery":true}""",
        )
        for (role in StoryRole.entries) {
            for (raw in contexts) {
                verifyExcluded(role, raw)
            }
        }
    }

    /** Assert one excluded request retains its exact legacy or extraction field order. */
    private fun verifyExcluded(role: StoryRole, raw: String) {
        val context = json.readTree(raw)
        val shape = schema(request(role, context))
        val ordered = LocalStorySchema.fields(role, context)
        assertEquals(ordered, shape.required("properties").fieldNames().asSequence().toList())
        if (role == StoryRole.ARCHITECT && LocalOpeningRosterStory.enabled(role, context)) {
            assertEquals(LocalOpeningRosterStory.fields(context), ordered)
        } else {
            assertEquals(legacyOrder(role, context), ordered, "$role/$raw")
        }
        assertEquals(false, shape["additionalProperties"].asBoolean())
    }

    /** Reconstruct the pre-ordering composition, using existing selected modes and slot ownership. */
    private fun legacyOrder(role: StoryRole, context: JsonNode): List<String> {
        val unmarked = context.deepCopy<ObjectNode>().put("residentRoles", false)
        val legacy = LocalStorySchema.fields(role, unmarked)
        val past = if (LocalPlaceHistoryStory.hasPast(role, context)) LocalPlaceHistoryStory.PAST_FIELDS else emptyList()
        val base = legacy - past.toSet()
        return base + LocalResidentRolesStory.fields(role, context, base) + past
    }

    private val fullScene = listOf(
        "place", "person", "personRole", "need", "secondPerson", "secondRole", "secondNeed",
        "thirdPerson", "thirdRole", "thirdNeed", "opening", "central", "side",
    )
}
