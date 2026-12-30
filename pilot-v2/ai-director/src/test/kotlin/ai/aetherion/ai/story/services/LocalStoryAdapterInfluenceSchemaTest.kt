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

class LocalStoryAdapterInfluenceSchemaTest {
    private val json = ObjectMapper()

    @Test
    fun `hero receives exact named influence targets without invented neighbours`() {
        val request = capture(
            """{"battle":{"next":"p1","legal":["END_TURN"]},"current":{"words":"Обращаюсь к Дине"},
                "influenceTargets":{"PARLEY:resident:opening":{"person":"Дина","need":"Сберечь мост"},
                "PEACE:resident:second":{"person":"Риан","need":"Защитить дом"}}}""",
        )
        assertEquals(
            listOf("END_TURN", "PARLEY:resident:opening", "PEACE:resident:second", "UNKNOWN"),
            choices(request),
        )
        assertEquals(listOf("order"), schema(request)["required"].map { it.asText() })
        assertTrue(instruction(request).contains("Прекращение платы"))
        assertTrue(instruction(request).contains("UNKNOWN"))
        assertTrue(instruction(request).length < 2000)
    }

    @Test
    fun `ceasefire with a shared purpose is distinct from a request during combat`() {
        val request = capture(
            """{"battle":{"next":"p1","legal":["SECOND_WIND"]},"current":{"words":"Прекратим схватку ради каравана."},
                "influenceTargets":{"PARLEY:resident:opening":{"person":"Дина","need":"Сберечь мост"},
                "PEACE:resident:opening":{"person":"Дина","need":"Сберечь мост"}}}""",
        )
        assertEquals(listOf("SECOND_WIND", "PARLEY:resident:opening", "PEACE:resident:opening", "UNKNOWN"), choices(request))
        val task = instruction(request)
        assertTrue(task.contains("общая цель после перемирия не меняет PEACE"))
        assertTrue(task.contains("При согласии на PARLEY бой продолжится"))
        assertTrue(task.length < 2000)
    }

    @Test
    fun `unavailable and foreign target keys cannot enter through legal or plan options`() {
        val request = capture(
            """{"battle":{"next":"p2","legal":["END_TURN","PARLEY:resident:third"]},
                "current":{"words":"Говорю"},"planOptions":["PEACE:resident:third"],
                "influenceTargets":{"PARLEY:p1":{"person":"Герой","need":"Уйти"},
                "PEACE:resident:forged":{"person":"Чужой","need":"Уйти"},
                "PARLEY:resident:opening":"Дина","PEACE:resident:second":{"person":"Риан","need":""}}}""",
        )
        assertEquals(listOf("END_TURN", "UNKNOWN"), choices(request))
    }

    @Test
    fun `missing targets never authorize negotiation even through stale legal options`() {
        val request = capture(
            """{"battle":{"next":"p1","legal":["WEAPON","PEACE:resident:opening"]},
                "current":{"words":"Говорю"},"planOptions":["PARLEY:resident:second"]}""",
        )
        assertEquals(listOf("WEAPON", "UNKNOWN"), choices(request))
    }

    @Test
    fun `npc and absent hero line exclude influence targets`() {
        for ((next, current) in listOf("npc" to "null", "npc" to "{\"words\":\"Говорю\"}", "p1" to "null")) {
            val request = capture(
                """{"battle":{"next":"$next","legal":["TRUCE","PARLEY:resident:opening"]},"current":$current,
                    "influenceTargets":{"PARLEY:resident:opening":{"person":"Дина","need":"Уйти"}}}""",
            )
            assertEquals(listOf("TRUCE", "UNKNOWN"), choices(request))
        }
    }

    @Test
    fun `confirmed influence assessment has only four constrained fields`() {
        val request = capture(influenceContext)
        val schema = schema(request)
        val fields = listOf("reception", "attitude", "skill", "repeat")
        assertEquals(fields, schema["required"].map { it.asText() })
        assertEquals(fields, schema["properties"].fieldNames().asSequence().toList())
        assertFalse(schema["additionalProperties"].asBoolean())
        val props = schema["properties"]
        assertEquals(listOf("WILLING", "UNWILLING", "HESITANT", "UNCLEAR"), props["reception"]["enum"].map { it.asText() })
        assertEquals(listOf("FRIENDLY", "INDIFFERENT", "HOSTILE"), props["attitude"]["enum"].map { it.asText() })
        assertEquals(listOf("PERSUASION", "INTIMIDATION", "PERFORMANCE", "DECEPTION"), props["skill"]["enum"].map { it.asText() })
        assertEquals(listOf("NEW", "SAME"), props["repeat"]["enum"].map { it.asText() })
        assertTrue(instruction(request).contains("тем же способом, даже при смене навыка"))
        assertTrue(instruction(request).contains("Никаких реплик"))
        assertTrue(instruction(request).length < 2000)
    }

    @Test
    fun `public voice rejects empty long numeric and mechanical extra fields`() {
        val request = capture("""{"parleyVoice":{"replyByResident":"Дина","quoteFromHero":{"author":"Тая","words":"Мира!"}}}""")
        assertTrue(instruction(request).contains("replyByResident"))
        assertTrue(instruction(request).contains("Не меняй стороны сделки"))
        val schemaNode = schema(request)
        assertEquals(listOf("onAgreement", "onRefusal"), schemaNode["required"].map { it.asText() })
        val schema = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(schemaNode.toString().byteInputStream())
        fun response(agreement: String, refusal: String = "Мне это не подходит.", extra: String = "") = json.readTree(
            """{"onAgreement":${json.writeValueAsString(agreement)},"onRefusal":${json.writeValueAsString(refusal)}$extra}""",
        )
        assertTrue(schema.validate(response("Я согласна.")).isEmpty())
        assertTrue(schema.validate(response("а".repeat(150))).isEmpty())
        for (bad in listOf("", " ", "а".repeat(151), "Отдам 5 монет.", "Да.\nНо потом.")) {
            assertTrue(schema.validate(response(bad)).isNotEmpty())
            assertTrue(schema.validate(response("Да.", bad)).isNotEmpty())
        }
        assertTrue(schema.validate(response("Да.", extra = ",\"dc\":\"15\"")).isNotEmpty())
    }

    @Test
    fun `other story roles ignore influence assessment marker`() {
        val request = capture(influenceContext, StoryRole.GM)
        assertEquals(listOf("kind", "reply", "development"), schema(request)["required"].map { it.asText() })
    }

    private fun schema(request: JsonNode) = request["response_format"]["json_schema"]["schema"]
    private fun choices(request: JsonNode) = schema(request)["properties"]["order"]["enum"].map { it.asText() }
    private fun instruction(request: JsonNode) = request["messages"][0]["content"].asText()
}

private fun capture(context: String, role: StoryRole = StoryRole.TACTIC): JsonNode {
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

private val influenceContext = """{"influence":{"person":"Дина","need":"Сберечь мост","words":"Оставьте плату",
    "hero":"Тая","ceasefire":false,"previousFailures":[{"words":"Давайте дружить","skill":"PERSUASION"}],
    "recent":[],"place":"Пристань"},"battle":{"legal":["END_TURN"]}}"""
