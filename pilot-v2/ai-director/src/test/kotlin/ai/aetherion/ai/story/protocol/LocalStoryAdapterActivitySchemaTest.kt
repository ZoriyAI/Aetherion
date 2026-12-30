package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

class LocalStoryAdapterActivitySchemaTest {
    @Test
    fun `activity role offers only available choices and safe nonactions`() {
        val request = capture(StoryRole.ACTIVITY, """{"current":"Сплю","person":"Дина","activities":["SHORT"]}""")
        val schema = request.path("response_format").path("json_schema")
        assertEquals("ACTIVITY", schema.path("name").asText())
        assertEquals(listOf("kind", "reply"), schema.path("schema").path("required").map { it.asText() })
        assertEquals(listOf("SHORT", "NONE", "ASK"), schema.path("schema").path("properties").path("kind").path("enum").map { it.asText() })
        assertFalse(schema.path("schema").path("additionalProperties").asBoolean())
    }

    @Test
    fun `narrator cannot offer activities even when stale context includes them`() {
        val request = capture(StoryRole.GM, """{"current":{"kind":"FREE"},"activities":["SHORT","LONG","DUEL"]}""")
        val choices = request.path("response_format").path("json_schema").path("schema").path("properties").path("kind").path("enum")
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), choices.map { it.asText() })
    }

    @Test
    fun `tactic schema preserves the weapon order without adding unavailable unarmed orders`() {
        val request = capture(StoryRole.TACTIC, """{"battle":{"legal":["WEAPON"],"weapon":"weapon:dagger"}}""")
        val choices = request.path("response_format").path("json_schema").path("schema").path("properties").path("order").path("enum")
        assertEquals(listOf("WEAPON", "UNKNOWN"), choices.map { it.asText() })
        val instruction = request.path("messages")[0].path("content").asText()
        assertTrue("battle.weapon" in instruction && "UNKNOWN" in instruction)
    }

    @Test
    fun questionTopicsAreUnavailableForOrdinaryNarration() {
        val topics = """"marketTopics":{"PRICE:weapon:dagger":"Кинжал","RECEIPT:weapon:club":"Дубинка","BUY_THIRD":"X"}"""
        fun choices(kind: String): List<String> {
            val request = capture(StoryRole.GM, """{"current":{"kind":"$kind"},$topics}""")
            return request["response_format"]["json_schema"]["schema"]["properties"]["kind"]["enum"].map { it.asText() }
        }
        assertEquals(listOf("ANSWER", "PRICE:weapon:dagger", "RECEIPT:weapon:club"), choices("QUESTION"))
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), choices("FREE"))
    }

    @Test
    fun optionalPurchaseRequiresTheExactAvailableSeller() {
        val data = """{"current":"Куплю кинжал","activities":["SHORT","BUY_SECOND","BUY_FORGED"]}"""
        val schema = capture(StoryRole.ACTIVITY, data)["response_format"]["json_schema"]["schema"]
        assertEquals(listOf("SHORT", "BUY_SECOND", "NONE", "ASK"), schema["properties"]["kind"]["enum"].map { it.asText() })
    }

    @Test
    fun freeRequestsMayPassThroughActivitiesAndOnlyScenesCanChangeTheWorld() {
        val base = """{"current":"Наблюдаю за огнём","activities":["SHORT","LONG","HIRE_CLARIFY"]}"""
        val task = capture(StoryRole.ACTIVITY, base)["messages"][0]["content"].asText()
        assertTrue(task.contains("По умолчанию NONE"))
        assertTrue(task.contains("Только намерение отдохнуть"))
        assertTrue(task.contains("HIRE_CLARIFY возможен только"))
        val gm = capture(StoryRole.GM, """{"current":{"kind":"FREE","words":"Наблюдаю за огнём"}}""")
        assertTrue(gm["messages"][0]["content"].asText().contains("Только SCENE меняет историю"))
        val inquiry = capture(StoryRole.GM, """{"current":{"kind":"QUESTION","words":"Зачем?"}}""")
        assertFalse(inquiry["messages"][0]["content"].asText().contains("Только SCENE меняет историю"))
    }

    @Test
    fun serviceIntentHasNoPowerToSelectAContactOrAssignWork() {
        val request = capture(StoryRole.SERVICE_INTENT, """{"current":"Помогу сама."}""")
        val schema = request["response_format"]["json_schema"]["schema"]
        assertEquals(listOf("worker"), schema["required"].map { it.asText() })
        assertEquals(listOf("SELF", "NEITHER", "OTHER"), schema["properties"]["worker"]["enum"].map { it.asText() })
        assertEquals(0.0, request["temperature"].asDouble())
        assertEquals(48, request["max_tokens"].asInt())
    }

    @Test
    fun scopeMayClassifyWordsButCannotSupplyASpeakerOrAReplacementTerm() {
        val data = """{"current":"Можно изменить место?","scopeOnly":true}"""
        val request = capture(StoryRole.ACCOUNT_REVIEW, data)
        val schema = request.at("/response_format/json_schema/schema")
        assertEquals(listOf("scope"), schema["required"].map { it.asText() })
        assertEquals(listOf("PLAY", "WORDS", "OFFER"), schema.at("/properties/scope/enum").map { it.asText() })
        assertFalse(schema["additionalProperties"].asBoolean())
        assertTrue(request.at("/messages/0/content").asText().contains("WORDS"))
    }

    @Test
    fun dictationScopeCannotPickAnotherPlayerOrInventConsent() {
        val data = """{"current":"Мира подожди меня","scopeOnly":true,"companion":"Мира"}"""
        val request = capture(StoryRole.ACCOUNT_REVIEW, data)
        val schema = request.at("/response_format/json_schema/schema")
        assertEquals(listOf("scope"), schema["required"].map { it.asText() })
        assertEquals(listOf("PLAY", "WORDS"), schema.at("/properties/scope/enum").map { it.asText() })
        assertFalse(schema["additionalProperties"].asBoolean())
        assertTrue("companion" in request.at("/messages/0/content").asText())
    }

    @Test
    fun speechQuestionCanOnlySelectATopic() {
        val request = capture(StoryRole.ACCOUNT_REVIEW, """{"current":"Все согласились?","speechQuestion":true}""")
        assertEquals("""{"current":"Все согласились?"}""", request.at("/messages/1/content").asText())
        val schema = request.at("/response_format/json_schema/schema")
        assertEquals(listOf("topic"), schema["required"].map { it.asText() })
        assertEquals(listOf("OTHER", "CONSENT"), schema.at("/properties/topic/enum").map { it.asText() })
        assertFalse(schema["additionalProperties"].asBoolean())
    }

    @Test
    fun assessmentBindsOnlyTheSuppliedPositionsAndMayDisambiguateAQuestion() {
        val data = """{"accounts":[{"position":9},{"position":12}],"current":"Условие прежнее?","clarification":true}"""
        val request = capture(StoryRole.ACCOUNT_REVIEW, data)
        val schema = request.at("/response_format/json_schema/schema")
        assertEquals(listOf("9", "12", "purpose"), schema["required"].map { it.asText() })
        assertEquals(listOf("QUESTION", "ACTION"), schema.at("/properties/purpose/enum").map { it.asText() })
        assertFalse(schema["additionalProperties"].asBoolean())
        assertEquals(0.0, request["temperature"].asDouble())
        assertTrue(request.at("/messages/0/content").asText().contains("purpose"))
    }

    @Test
    fun continuationConstrainsOnlyTheRecordedConsequenceOfADialogue() {
        val context = """{"current":{"kind":"FREE","words":"Напоминаю об условиях."},"resumeAccount":true}"""
        val request = capture(StoryRole.GM, context)
        val fields = request.at("/response_format/json_schema/schema/properties")
        assertEquals(listOf("SCENE", "ASK"), fields.at("/kind/enum").map { it.asText() })
        assertEquals(listOf(""), fields.at("/development/enum").map { it.asText() })
        assertFalse(fields["reply"].has("enum"))
        val fresh = capture(StoryRole.GM, context.replace("true", "false"))
        assertTrue("RULE" in fresh.at("/response_format/json_schema/schema/properties/kind/enum").map { it.asText() })
        assertFalse(fresh.at("/response_format/json_schema/schema/properties/development").has("enum"))
    }
}

private fun capture(role: StoryRole, context: String): JsonNode {
    val json = ObjectMapper()
    var request: JsonNode? = null
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/v1/chat/completions") { exchange ->
        request = json.readTree(exchange.requestBody)
        val reply = json.writeValueAsBytes(
            mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to "{}")))),
        )
        exchange.sendResponseHeaders(200, reply.size.toLong())
        exchange.responseBody.use { it.write(reply) }
    }
    server.start()
    try {
        LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null).propose(role, context)
        return requireNotNull(request)
    } finally {
        server.stop(0)
    }
}
