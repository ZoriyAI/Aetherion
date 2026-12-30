package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

class LocalStoryAdapterServiceSchemaTest {
    private val json = ObjectMapper()
    private val contact = "service:" + "a".repeat(32)

    @Test
    fun `activity accepts only supplied hire keys and preserves other actions`() {
        val request = capture(
            StoryRole.ACTIVITY,
            """{"activities":["SHORT","HIRE_SECOND","HIRE_CLARIFY","HIRE_FORGED"],"serviceTopics":{"HIRE_SECOND":"Дина"}}""",
        )
        assertEquals(listOf("kind", "reply"), schema(request)["required"].map { it.asText() })
        assertEquals(listOf("SHORT", "HIRE_SECOND", "HIRE_CLARIFY", "NONE", "ASK"), choices(request))
        assertTrue(instruction(request).contains("Предпочти HIRE_*"))
        assertTrue(instruction(request).contains("не самого исполнителя"))
    }

    @Test
    fun `question accepts only supplied nonblank service topics and keeps existing topics`() {
        val request = capture(
            StoryRole.GM,
            """{"current":{"kind":"QUESTION"},"serviceTopics":{"HIRE_OPENING":"Дина","MY_HIRES":"Мои договоры",
                "HIRE_CLARIFY":"Уточнить собеседника","HIRE_THIRD":"","HIRE_SECOND":{},"BUY_OPENING":"Дина"},
                "marketTopics":{"PRICE:weapon:dagger":"Кинжал"},"memoryTopics":{"MY_AID":"Помощь"}}""",
        )
        assertEquals(listOf("ANSWER", "PRICE:weapon:dagger", "MY_AID", "HIRE_OPENING", "MY_HIRES", "HIRE_CLARIFY"), choices(request))
        assertEquals(listOf(""), schema(request)["properties"]["development"]["enum"].map { it.asText() })
        assertTrue(instruction(request).contains("reply и development пусты"))
        assertTrue(instruction(request).contains("Вопрос не означает найм"))
    }

    @Test
    fun `service topics never authorize ordinary narration or unavailable activities`() {
        val context = """{"current":{"kind":"FREE"},"activities":["SHORT"],"serviceTopics":{"HIRE_THIRD":"Дина"}}"""
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), choices(capture(StoryRole.GM, context)))
        assertEquals(listOf("SHORT", "NONE", "ASK"), choices(capture(StoryRole.ACTIVITY, context)))
        assertEquals(listOf("ANSWER"), choices(capture(StoryRole.GM, """{"current":{"kind":"QUESTION"}}""")))
    }

    @Test
    fun `service architect has exactly five fields despite unrelated flags`() {
        val request = capture(
            StoryRole.ARCHITECT,
            """{"serviceInquiry":true,"localPassage":true,"sceneResidents":true,"placeMemory":true,"placeReturn":true,
                "current":"Кто может перевезти меня?","contacts":{"$contact":
                {"person":"Лира","work":"Перевозка на своей лодке","asset":"Лодка","rate":"SKILLED"}}}""",
        )
        val fields = listOf("kind", "person", "work", "asset", "reply")
        assertEquals(fields, schema(request)["required"].map { it.asText() })
        assertEquals(fields, schema(request)["properties"].fieldNames().asSequence().toList())
        assertFalse(schema(request)["additionalProperties"].asBoolean())
        assertTrue(request["response_format"]["json_schema"]["strict"].asBoolean())
        assertEquals(listOf("SKILLED", "UNTRAINED", "FAVOR", contact, "NONE", "ASK"), choices(request))
        for (phrase in listOf("обычная строка", "отдельного исполнителя", "владелец средства", "Не назначай цены")) {
            assertTrue(instruction(request).contains(phrase))
        }
        assertFalse(instruction(request).contains("central"))
    }

    @Test
    fun `malformed foreign and nonobject contacts cannot enter enum`() {
        val request = capture(
            StoryRole.ARCHITECT,
            """{"serviceInquiry":true,"contacts":{"service:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB":"Лира",
                "hire:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa":{"person":"Лира","work":"Помочь","asset":"","rate":"FAVOR"},
                "service:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb":"Лира",
                "service:cccccccccccccccccccccccccccccccc":{"person":"Лира","work":"","asset":"","rate":"FAVOR"},
                "service:dddddddddddddddddddddddddddddddd":{"person":"Лира","work":"Помочь","asset":"","rate":"RENT"},
                "service:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee":{"person":"Лира","work":"Помочь","rate":"FAVOR"}}}""",
        )
        assertEquals(listOf("SKILLED", "UNTRAINED", "FAVOR", "NONE", "ASK"), choices(request))
    }

    @Test
    fun `service marker never changes other roles or ordinary architect`() {
        val data = """{"serviceInquiry":true,"current":{"kind":"QUESTION"}}"""
        assertEquals(listOf("kind", "reply", "development"), schema(capture(StoryRole.GM, data))["required"].map { it.asText() })
        assertEquals(listOf("kind", "reply"), schema(capture(StoryRole.ACTIVITY, data))["required"].map { it.asText() })
        val ordinary = schema(capture(StoryRole.ARCHITECT, """{"serviceInquiry":false}"""))["required"].map { it.asText() }
        assertEquals(listOf("place", "person", "need", "opening", "central", "side"), ordinary)
    }

    @Test
    fun `service schema rejects extra missing multiline nonstring and overlong fields`() {
        val node = schema(capture(StoryRole.ARCHITECT, """{"serviceInquiry":true}"""))
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(node.toString().byteInputStream())
        val base = mapOf("kind" to "SKILLED", "person" to "Лира", "work" to "Владелица сама перевозит", "asset" to "Лодка", "reply" to "")
        assertTrue(validator.validate(json.valueToTree(base)).isEmpty())
        for ((field, limit) in mapOf("person" to 60, "work" to 120, "asset" to 80, "reply" to 200)) {
            assertTrue(validator.validate(json.valueToTree(base + (field to "а".repeat(limit)))).isEmpty())
            for (bad in listOf("а".repeat(limit + 1), "да\nнет", 10)) {
                assertTrue(validator.validate(json.valueToTree(base + (field to bad))).isNotEmpty())
            }
        }
        assertTrue(validator.validate(json.valueToTree(base + ("priceCp" to 200))).isNotEmpty())
        assertTrue(validator.validate(json.valueToTree(base - "reply")).isNotEmpty())
        assertTrue(validator.validate(json.valueToTree(base + ("kind" to "RENT"))).isNotEmpty())
    }

    private fun schema(request: JsonNode) = request["response_format"]["json_schema"]["schema"]
    private fun choices(request: JsonNode) = schema(request)["properties"]["kind"]["enum"].map { it.asText() }
    private fun instruction(request: JsonNode) = request["messages"][0]["content"].asText()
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
        LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null, measure = {}).propose(role, context)
        return requireNotNull(request)
    } finally {
        server.stop(0)
    }
}
