package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Real loopback requests prove schema negotiation; model extraction and campaign parsing remain separate gates. */
internal class LocalOpeningRosterStoryTest : ResidentRolesRequestFixture() {
    @Test
    fun editDistinguishesRetainingExistingPeopleFromAnUnconstrainedNewCast() {
        val context = json.readTree("""{"openingRosterQuery":true,"existingPeople":[{"person":"Eva","role":"guide"}]}""")
        val response = """{"keepExisting":true,"explicitCount":null,"countText":null,"residents":[]}"""
        val shape = schema(request(StoryRole.ARCHITECT, context, response))
        assertEquals("keepExisting", shape.at("/required/0").asText())
        assertEquals("boolean", shape.at("/properties/keepExisting/type").asText())
        assertValid(shape, response)
    }

    @Test
    fun `independent query supersedes draft modes and retains exact public context`() {
        val context = json.readTree(
            """{"openingRosterQuery":true,"sceneResidents":true,"residentRoles":true,"placeMemory":true,
            "knowledgeMenu":["ONE"],"validationError":"RESIDENT_IS_HERO","heroNames":["Ari"],"locale":"RU"}""",
        )
        val response = """{"explicitCount":null,"countText":null,"residents":[]}"""
        val captured = request(StoryRole.ARCHITECT, context, response)
        val shape = schema(captured)
        assertEquals(listOf("countText", "residents", "explicitCount"), shape["required"].map { it.asText() })
        assertEquals(LocalOpeningRosterStory.fields, shape["properties"].fieldNames().asSequence().toList())
        assertFalse(shape["additionalProperties"].asBoolean())
        assertFalse(shape.at("/properties/residents/items/additionalProperties").asBoolean())
        assertEquals(listOf("name", "role"), shape.at("/properties/residents/items/required").map { it.asText() })
        assertEquals(1024, captured["max_tokens"].asInt())
        assertEquals(0.0, captured["temperature"].asDouble())
        assertEquals(context, json.readTree(captured.at("/messages/1/content").asText()))
        assertFalse(captured.at("/chat_template_kwargs/enable_thinking").asBoolean())
    }

    @Test
    fun `schema accepts duplicate occupations unknown identity and exact quote bound`() {
        val shape = querySchema()
        val resident = """{"name":null,"role":null}"""
        val unknown = """{"explicitCount":null,"countText":null,"residents":[]}"""
        assertValid(shape, unknown)
        assertValid(shape, unknown.replace("\"countText\":null", "\"countText\":\"${"x".repeat(300)}\""))
        for (person in listOf(resident, """{"name":"Ari","role":"Mapper"}""")) {
            assertValid(shape, """{"explicitCount":2,"countText":"two mappers","residents":[$person,$person]}""")
        }
        for (count in 1..3) assertValid(shape, """{"explicitCount":$count,"countText":"exact quote","residents":[]}""")
    }

    @Test
    fun `schema rejects unknown fields missing identity wrong types and excess bounds`() {
        val shape = querySchema()
        val resident = """{"name":null,"role":null}"""
        val valid = """{"explicitCount":null,"countText":null,"residents":[]}"""
        val invalid = listOf(
            "{}", valid.replace("null,\"countText", "0,\"countText"),
            valid.replace("null,\"countText", "4,\"countText"), valid.replace("null,\"countText", "\"2\",\"countText"),
            valid.replace("[]", "null"), valid.replace("[]", "[$resident,$resident,$resident,$resident]"),
            valid.replace("[]", "[{\"name\":null}]"), valid.replace("[]", "[{\"name\":null,\"role\":7}]"),
            valid.replace("[]", "[{\"name\":null,\"role\":null,\"need\":\"extra\"}]"),
            valid.dropLast(1) + ",\"opening\":\"extra\"}",
            valid.replace("\"countText\":null", "\"countText\":\"${"x".repeat(301)}\""),
        )
        for (candidate in invalid) assertTrue(violations(shape, candidate).isNotEmpty(), candidate)
    }

    @Test
    fun `guide preserves enumeration repeated jobs unknown facts and edit corrections`() {
        val captured = request(StoryRole.ARCHITECT, json.readTree("""{"openingRosterQuery":true}"""))
        val guide = instruction(captured)
        for (term in listOf(
            "premise", "explicitCount:null, countText:null, residents:[]", "два мастера и лекарь означают 3",
            "дословный непрерывный", "перечисленными занятиями", "300", "отдельными элементами", "иначе null",
            "вне начальной сцены", "heroNames", "existingPeople", "явно изменённое занятие", "locale",
        )) {
            assertTrue(term in guide, term)
        }
        assertFalse("personRole" in guide || "central" in guide || "worldTerms" in guide)
    }

    @Test
    fun `only a true top-level boolean enables the architect query`() {
        for (role in StoryRole.entries) {
            val baseline = request(role, json.readTree("{}"))
            val flags = listOf("false", "\"true\"", "1", "null") + if (role == StoryRole.ARCHITECT) emptyList() else listOf("true")
            for (flag in flags) {
                val changed = request(role, json.readTree("""{"openingRosterQuery":$flag}"""))
                assertEquals(schema(baseline), schema(changed), "$role/$flag")
                assertEquals(instruction(baseline), instruction(changed), "$role/$flag")
                assertEquals(baseline["max_tokens"], changed["max_tokens"])
                assertEquals(baseline["temperature"], changed["temperature"])
            }
        }
        val nested = request(StoryRole.ARCHITECT, json.readTree("""{"editingDraft":{"openingRosterQuery":true}}"""))
        assertEquals(StoryRole.ARCHITECT.fields, schema(nested)["required"].map { it.asText() })
    }

    private fun querySchema(): JsonNode = schema(
        request(StoryRole.ARCHITECT, json.readTree("""{"openingRosterQuery":true,"locale":"RU"}""")),
    )

    private fun assertValid(shape: JsonNode, value: String) {
        assertTrue(violations(shape, value).isEmpty(), value)
    }

    private fun violations(shape: JsonNode, value: String) = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
        .getSchema(shape.toString().byteInputStream()).validate(json.readTree(value))
}

/** Only known ordinary draft slots receive forced values; unrelated response contracts retain their shape. */
internal class LocalOpeningRosterDraftTest : ResidentRolesRequestFixture() {
    @Test
    fun `draft fixes exact names repeated occupations and empty slots without adding fields`() {
        val context = json.readTree(
            """{"sceneResidents":true,"residentRoles":true,"openingRosterSize":2,"worldTerms":{"locale":"RU"},
            "openingRoster":{"person":"Зоя","personRole":"Мастер","secondRole":"Мастер",
            "thirdPerson":"","thirdRole":"","thirdNeed":"","unknown":"ignored"}}""",
        )
        val captured = request(StoryRole.ARCHITECT, context)
        val shape = schema(captured)
        for (field in listOf("person", "personRole", "secondRole", "thirdPerson", "thirdRole", "thirdNeed")) {
            assertEquals(listOf(context.at("/openingRoster/$field").asText()), shape.at("/properties/$field/enum").map { it.asText() })
        }
        assertFalse(shape["properties"].has("unknown"))
        assertFalse(shape.at("/properties/secondPerson").has("enum"))
        assertEquals(context, json.readTree(captured.at("/messages/1/content").asText()))
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(shape.toString().byteInputStream())
        val result = shape["required"].associate { it.asText() to "" } +
            mapOf("person" to "Зоя", "personRole" to "Мастер", "secondRole" to "Мастер")
        assertTrue(validator.validate(json.valueToTree(result)).isEmpty())
        for (field in listOf("personRole", "thirdPerson", "thirdRole", "thirdNeed")) {
            assertTrue(validator.validate(json.valueToTree(result + (field to "Другой"))).isNotEmpty(), field)
        }
        for (term in listOf("openingRosterSize", "точное число", "не добавляй", "придумай его по premise", "цели")) {
            assertTrue(term in instruction(captured), term)
        }
    }

    @Test
    fun `roster constraints do not reach legacy passage service return tools or other roles`() {
        val modes = listOf(
            "{}",
            """{"sceneResidents":true}""",
            """{"residentRoles":true}""",
            """{"localPassage":true,"residentRoles":true}""",
            """{"sceneResidents":true,"residentRoles":true,"localPassage":true}""",
            """{"sceneResidents":true,"residentRoles":true,"placeReturn":true}""",
            """{"sceneResidents":true,"residentRoles":true,"serviceInquiry":true}""",
            """{"sceneResidents":true,"residentRoles":true,"knowledgeMenu":["ONE"]}""",
        )
        for (role in StoryRole.entries) {
            for (mode in modes) verifyUnchanged(role, mode)
        }
    }

    private fun verifyUnchanged(role: StoryRole, mode: String) {
        val context = json.readTree(mode)
        val baseline = request(role, context)
        val changed = context.deepCopy<ObjectNode>().put("openingRosterSize", 1)
        changed.set<JsonNode>("openingRoster", json.readTree("""{"personRole":"Exact","thirdPerson":""}"""))
        val marked = request(role, changed)
        assertEquals(schema(baseline), schema(marked), "$role/$mode")
        assertEquals(instruction(baseline), instruction(marked), "$role/$mode")
    }
}
