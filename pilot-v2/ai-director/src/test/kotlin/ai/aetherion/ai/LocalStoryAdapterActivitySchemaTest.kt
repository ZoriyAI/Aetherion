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
    private val json = ObjectMapper()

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

    private fun capture(role: StoryRole, context: String): JsonNode {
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
}
