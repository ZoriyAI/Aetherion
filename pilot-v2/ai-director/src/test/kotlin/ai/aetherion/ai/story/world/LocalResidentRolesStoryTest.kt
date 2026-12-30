package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

/** Captures the real loopback protocol; these checks prove contracts, not live model semantics. */
internal class LocalResidentRolesStoryTest : ResidentRolesRequestFixture() {

    @Test
    fun `role extension has exact required fields in every architect draft mode`() {
        for (mode in listOf(emptyMap(), mapOf("sceneResidents" to true), mapOf("localPassage" to true))) {
            verifyMode(mode, history = false)
            verifyMode(mode, history = true)
        }
    }

    private fun verifyMode(mode: Map<String, Boolean>, history: Boolean) {
        val context = json.valueToTree<JsonNode>(mode + ("placeMemory" to history))
        val legacy = schema(request(StoryRole.ARCHITECT, context))
        val marked = context.deepCopy<ObjectNode>().put("residentRoles", true)
        val current = schema(request(StoryRole.ARCHITECT, marked))
        val expectedRoles = if (mode.isEmpty()) roles.take(1) else roles
        val legacyFields = legacy.required("required").map { it.asText() }
        val past = if (mode.isNotEmpty() && history) LocalPlaceHistoryStory.PAST_FIELDS else emptyList()
        val fullScene = listOf(
            "place", "person", "personRole", "need", "secondPerson", "secondRole", "secondNeed",
            "thirdPerson", "thirdRole", "thirdNeed", "opening", "central", "side",
        )
        val expected = if (mode["sceneResidents"] == true) {
            fullScene + past
        } else {
            legacyFields - past.toSet() + expectedRoles + past
        }
        assertEquals(expected, current.required("required").map { it.asText() })
        assertEquals(expected, current.required("properties").fieldNames().asSequence().toList())
        assertFalse(current.required("additionalProperties").booleanValue())
        assertRoleBounds(current, expectedRoles)
    }

    @Test
    fun `absent false and textual markers retain legacy schemas and instructions`() {
        for (role in StoryRole.entries) {
            for (mode in listOf("{}", """{"sceneResidents":true,"placeMemory":true}""", """{"localPassage":true}""")) {
                assertLegacyMode(role, json.readTree(mode))
            }
        }
    }

    private fun assertRoleBounds(schema: JsonNode, expected: List<String>) {
        for (field in expected) {
            assertEquals("string", schema.at("/properties/$field/type").asText())
            assertEquals(ResidentRoleFields.LIMIT, schema.at("/properties/$field/maxLength").asInt())
        }
    }

    private fun assertLegacyMode(role: StoryRole, plain: JsonNode) {
        val original = request(role, plain)
        for (flag in listOf(json.readTree("false"), json.readTree("\"true\""))) {
            val changed = plain.deepCopy<ObjectNode>().set<JsonNode>("residentRoles", flag)
            val marked = request(role, changed)
            assertEquals(schema(original), schema(marked), role.name)
            assertEquals(instruction(original), instruction(marked), role.name)
        }
        if (role != StoryRole.ARCHITECT) {
            val marked = request(role, plain.deepCopy<ObjectNode>().put("residentRoles", true))
            assertEquals(schema(original), schema(marked), role.name)
            assertEquals(instruction(original), instruction(marked), role.name)
        }
    }

    @Test
    fun `extension never changes tool service and return contracts`() {
        for (mode in listOf(
            """{"knowledgeMenu":["ONE"]}""",
            """{"serviceInquiry":true}""",
            """{"placeReturn":true,"returnResidents":{}}""",
        )) {
            val plain = json.readTree(mode)
            val baseline = request(StoryRole.ARCHITECT, plain)
            val marked =
                request(StoryRole.ARCHITECT, plain.deepCopy<ObjectNode>().put("residentRoles", true))
            assertEquals(schema(baseline), schema(marked))
            assertEquals(instruction(baseline), instruction(marked))
        }
    }

    @Test
    fun `roles allow repeated occupations and enforce exact fields type length and RU EN alphabet`() {
        for ((locale, occupation, foreign) in listOf(Triple("RU", "Картограф", "Mapper"), Triple("EN", "Mapper", "Картограф"))) {
            val context = json.readTree("""{"sceneResidents":true,"residentRoles":true,"worldTerms":{"locale":"$locale"}}""")
            val current = schema(request(StoryRole.ARCHITECT, context))
            val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
                .getSchema(current.toString().byteInputStream())
            val base = current.required("required").associate { it.asText() to "" } +
                roles.associateWith { occupation }
            assertTrue(validator.validate(json.valueToTree(base)).isEmpty())
            assertTrue(validator.validate(json.valueToTree(base + ("thirdRole" to ""))).isEmpty())
            assertTrue(validator.validate(json.valueToTree(base + ("personRole" to occupation.first().toString().repeat(80)))).isEmpty())
            for (invalid in listOf(
                base - "personRole",
                base + ("fourthRole" to occupation),
                base + ("personRole" to 7),
                base + ("personRole" to null),
                base + ("personRole" to occupation.repeat(81)),
                base + ("personRole" to foreign),
                base + ("personRole" to "$occupation\n$occupation"),
            )) {
                assertTrue(validator.validate(json.valueToTree(invalid)).isNotEmpty())
            }
        }
    }
}

/** Public role and speech attribution instructions retain identity across scene revisions. */
internal class LocalResidentRolesInstructionTest : ResidentRolesRequestFixture() {
    @Test
    fun `draft instructions preserve premise counts and stable identities on revisions in both languages`() {
        for ((locale, premise) in listOf("RU" to "Два картографа и одна певица", "EN" to "Two mappers and one singer")) {
            for (mode in listOf("sceneResidents", "localPassage")) {
                val context = json.readTree(
                    """{"$mode":true,"residentRoles":true,"worldTerms":{"locale":"$locale"},
                    "premise":"$premise","editingDraft":{"people":{"OPENING":{"person":"Ari","role":"Mapper"}}},
                    "validationError":"INVALID_TEXT:personRole"}""",
                )
                val captured = request(StoryRole.ARCHITECT, context)
                assertEquals(context, json.readTree(captured.at("/messages/1/content").asText()))
                assertDraftInstruction(instruction(captured))
            }
        }
    }

    private fun assertDraftInstruction(task: String) {
        val terms = roles + listOf(
            "80",
            "premise",
            "количества",
            "одинаковое занятие",
            "editingDraft",
            "личность",
            "worldTerms.locale",
        )
        for (term in terms) assertTrue(term in task, term)
        assertTrue("Роль пуста тогда и только тогда" in task)
        assertTrue("Не подставляй перечень профессий" in task)
        assertFalse("Картограф" in task || "Mapper" in task)
    }

    @Test
    fun `GM and witness use public role identity and distinguish quoted conditional speech`() {
        for (locale in listOf("RU", "EN")) {
            val people = """{"OPENING":{"person":"Ari","role":"Mapper"},"SECOND":{"person":"Bea","role":"Mapper"}}"""
            for ((role, mode) in listOf(
                StoryRole.GM to """"current":{"kind":"FREE","words":"If you help, I could join"}""",
                StoryRole.GM to """"answerOnly":true,"current":{"kind":"QUESTION"}""",
                StoryRole.GM to """"reviewAccounts":[],"current":{"kind":"QUESTION"}""",
                StoryRole.ACTIVITY to """"allowed":["NONE","ASK"],"words":"Speak to the mapper" """,
                StoryRole.ACCOUNT_REVIEW to """"witnessInquiry":"SOURCE","current":"Who agreed?"""",
                StoryRole.ACCOUNT_REVIEW to """"witnessInquiry":"CONFIRM","current":"What happened?"""",
            )) {
                val context = json.readTree("""{"people":$people,"group":{"worldTerms":{"locale":"$locale"}},$mode}""")
                assertPublicInstruction(instruction(request(role, context)), role)
            }
        }
    }

    private fun assertPublicInstruction(task: String, role: StoryRole) {
        val terms = listOf(
            "people.role", "identity", "не угадывай", "неоднозначен", "уточни",
            "цитату", "условное предложение", "отказ", "согласие",
        )
        for (term in terms) assertTrue(term in task, "$role: $term")
    }

    @Test
    fun `only entirely omitted negotiated roles signal the specific retry exception`() {
        for (mode in listOf("sceneResidents", "localPassage")) {
            val context = json.readTree("""{"$mode":true,"residentRoles":true}""")
            assertEquals(
                "MISSING_RESIDENT_ROLES",
                assertThrows(MissingResidentRoles::class.java) {
                    request(StoryRole.ARCHITECT, context, "{}")
                }.message,
            )
            // Partial or semantically invalid roles are deliberately passed to authoritative server validation.
            request(StoryRole.ARCHITECT, context, """{"personRole":null}""")
            request(StoryRole.ARCHITECT, context, """{"personRole":"","secondRole":"","thirdRole":""}""")
            for (malformed in listOf("", "{", "[]", "null")) request(StoryRole.ARCHITECT, context, malformed)
        }
        request(StoryRole.ARCHITECT, json.readTree("""{"sceneResidents":true}"""), "{}")
        request(StoryRole.ARCHITECT, json.readTree("""{"residentRoles":true}"""), "{}")
        request(StoryRole.GM, json.readTree("""{"residentRoles":true,"sceneResidents":true}"""), "{}")
    }
}

/** Only the HTTP request/response fixture is shared; role semantics remain test assertions. */
internal open class ResidentRolesRequestFixture {
    protected val json = ObjectMapper()
    protected val roles = ResidentRoleFields.names

    protected fun schema(request: JsonNode) = request.at("/response_format/json_schema/schema")
    protected fun instruction(request: JsonNode) = request.at("/messages/0/content").asText()

    protected fun request(role: StoryRole, context: JsonNode, response: String? = null): JsonNode {
        var captured: JsonNode? = null
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/v1/chat/completions") { exchange ->
            val incoming = json.readTree(exchange.requestBody)
            captured = incoming
            val content = response ?: json.writeValueAsString(schema(incoming).required("required").associate { it.asText() to "" })
            val envelope = json.writeValueAsBytes(
                mapOf(
                    "choices" to listOf(
                        mapOf(
                            "finish_reason" to "stop",
                            "message" to mapOf("content" to content),
                        ),
                    ),
                ),
            )
            exchange.sendResponseHeaders(200, envelope.size.toLong())
            exchange.responseBody.use { it.write(envelope) }
        }
        server.start()
        try {
            val result = LocalStoryAdapter(port = server.address.port, model = "test", keyFile = null, measure = {})
                .propose(role, context.toString())
            if (response != null) assertEquals(response, result)
            return requireNotNull(captured)
        } finally {
            server.stop(0)
        }
    }
}
