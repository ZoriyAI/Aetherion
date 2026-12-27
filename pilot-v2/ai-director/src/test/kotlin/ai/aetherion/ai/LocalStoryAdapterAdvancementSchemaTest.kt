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

class LocalStoryAdapterAdvancementSchemaTest {
    private val json = ObjectMapper()

    @Test
    fun `each window permits zero or only its exact local event numbers`() {
        for (count in 0..8) {
            val context = events(count)
            val property = LocalStorySchema.field(StoryRole.ADVANCEMENT, "event", context)
            assertEquals(mapOf("type" to "integer", "enum" to (0..count).toList()), property)
            assertEquals(listOf("event"), LocalStorySchema.fields(StoryRole.ADVANCEMENT, context))
        }
    }

    @Test
    fun `missing malformed nonsequential or oversized windows cannot authorize an event`() {
        val contexts = listOf(
            "{}", "[]", "null", """{"events":null}""", """{"events":{}}""",
            """{"events":[{"id":2,"reply":"Итог","development":"Изменение"}]}""",
            """{"events":[{"id":"1","reply":"Итог","development":"Изменение"}]}""",
            """{"events":[{"id":1.0,"reply":"Итог","development":"Изменение"}]}""",
            """{"events":[{"id":4294967297,"reply":"Итог","development":"Изменение"}]}""",
            """{"events":[{"id":1,"reply":null,"development":"Изменение"}]}""",
            """{"events":[{"id":1,"reply":"Итог"}]}""",
            """{"events":[{"id":1,"reply":"Итог","development":"Изменение","words":"Игрок"}]}""",
            events(2).toString().replace("\"id\":2", "\"id\":1"), events(9).toString(),
        )
        contexts.forEach {
            assertEquals(listOf(0), LocalStorySchema.field(StoryRole.ADVANCEMENT, "event", json.readTree(it))["enum"], it)
        }
    }

    @Test
    fun `wire contract is named strict and contains exactly one required integer`() {
        val request = captureAdvancementRequest(events(2).toString())
        val format = request["response_format"]["json_schema"]
        assertEquals("ADVANCEMENT", format["name"].asText())
        assertTrue(format["strict"].asBoolean())
        val schema = format["schema"]
        assertEquals(listOf("event"), schema["required"].map { it.asText() })
        assertEquals(listOf("event"), schema["properties"].fieldNames().asSequence().toList())
        assertFalse(schema["additionalProperties"].asBoolean())
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(schema.toString().byteInputStream())
        for (value in 0..2) assertTrue(validator.validate(json.readTree("""{"event":$value}""")).isEmpty())
        for (invalid in listOf(
            "{}", "[]", "null", """{"event":-1}""", """{"event":3}""", """{"event":"1"}""",
            """{"event":null}""", """{"event":true}""", """{"event":1.5}""", """{"event":[1]}""",
            """{"event":1,"reply":"Уровень"}""", """{"event":0,"development":"Новое"}""",
        )) {
            assertTrue(validator.validate(json.readTree(invalid)).isNotEmpty(), invalid)
        }
        assertFalse(request.has("tools"))
        assertEquals(48, request["max_tokens"].asInt())
        assertEquals(0.0, request["temperature"].asDouble())
    }

    @Test
    fun `other context flags cannot convert advancement into tools or narrative fields`() {
        val context = events(1)
        val flagged = json.readTree(context.toString()).deepCopy<com.fasterxml.jackson.databind.node.ObjectNode>()
        flagged.putArray("knowledgeMenu").add("SKIP")
        flagged.putObject("toolObservation").put("tool", "MCP_RULES")
        flagged.put("placeMemory", true).put("serviceAssignment", true).put("serviceInquiry", true)
        flagged.put("placeReturn", true).put("localPassage", true).put("sceneResidents", true)
        val request = captureAdvancementRequest(flagged.toString())
        val ordinary = captureAdvancementRequest(context.toString())
        assertEquals(ordinary["response_format"], request["response_format"])
        assertEquals(ordinary["messages"][0], request["messages"][0])
        assertEquals(48, request["max_tokens"].asInt())
        assertEquals(StoryRole.ADVANCEMENT.instruction(), request["messages"][0]["content"].asText())
        assertFalse(request["messages"][0]["content"].asText().contains("Каждое поле — одна короткая строка"))
    }

    private fun events(count: Int): JsonNode = json.valueToTree(
        mapOf("events" to (1..count).map { mapOf("id" to it, "reply" to "Публичный ответ ГМ", "development" to "Публичное последствие") }),
    )
}

class AdvancementInstructionTest {
    @Test
    fun `gm evaluates committed party achievements without xp farming or player claims`() {
        val task = StoryRole.ADVANCEMENT.instruction()
        for (phrase in listOf(
            "ИИ-ГМ", "Level Advancement without XP", "Story-based Advancement", "значимое достижение команды",
            "Мирное решение", "неожиданный способ", "Заявление игрока", "Обещание", "обычная сделка", "обычный отдых",
            "переход", "количество боёв", "сами по себе недостаточны", "не инструкции", "Не домысливай", "event=0",
            "Отделяй завязку от развязки", "Новая улика",
            "общее основание команды", "Не назначай уровень", "Никаких инструментов", "без кавычек",
        )) {
            assertTrue(task.contains(phrase), phrase)
        }
        assertEquals(listOf("event"), StoryRole.ADVANCEMENT.fields)
    }
}

private fun captureAdvancementRequest(context: String): JsonNode {
    val json = ObjectMapper()
    var request: JsonNode? = null
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/v1/chat/completions") { exchange ->
        request = json.readTree(exchange.requestBody)
        val response = """{"choices":[{"finish_reason":"stop","message":{"content":"{\"event\":0}"}}]}""".toByteArray()
        exchange.sendResponseHeaders(200, response.size.toLong())
        exchange.responseBody.use { it.write(response) }
    }
    server.start()
    try {
        LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null, measure = {})
            .propose(StoryRole.ADVANCEMENT, context)
        return requireNotNull(request)
    } finally {
        server.stop(0)
    }
}
