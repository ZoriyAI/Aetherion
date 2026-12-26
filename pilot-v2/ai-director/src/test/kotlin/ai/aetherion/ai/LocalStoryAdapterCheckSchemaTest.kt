package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicReference

class LocalStoryAdapterCheckSchemaTest {
    private val json = ObjectMapper()

    @Test
    fun `CHECK schema constrains skill ability and dc to SRD enums`() {
        val captured = AtomicReference<String>()
        val server = startCaptureServer(captured)
        try {
            val adapter = LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null)
            adapter.propose(StoryRole.CHECK, "{\"current\":{\"kind\":\"FREE\"}}")
        } finally {
            server.stop(0)
        }
        val props = json.readTree(captured.get())
            .path("response_format").path("json_schema").path("schema").path("properties")
        val skills = props.path("skill").path("enum").map { it.asText() }
        val abilities = props.path("ability").path("enum").map { it.asText() }
        val dcs = props.path("dc").path("enum").map { it.asText() }
        assertEquals(18, skills.filterNot { it == "NONE" }.distinct().size)
        assertEquals("NONE", skills.last())
        assertTrue("STEALTH" in skills && "PERCEPTION" in skills)
        assertEquals(listOf("STR", "DEX", "CON", "INT", "WIS", "CHA", ""), abilities)
        assertEquals((5..30).map(Int::toString) + "", dcs)
        assertEquals("5", dcs.first())
        assertEquals("30", dcs[25])
    }

    private fun startCaptureServer(captured: AtomicReference<String>): HttpServer {
        val payload = "{\"skill\":\"STEALTH\",\"ability\":\"DEX\",\"dc\":\"15\",\"onSuccess\":\"Pass\",\"onFailure\":\"Fail\"}"
        val reply = json.writeValueAsBytes(
            mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to payload)))),
        )
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/v1/chat/completions") { exchange ->
            captured.set(exchange.requestBody.readBytes().decodeToString())
            exchange.sendResponseHeaders(200, reply.size.toLong())
            exchange.responseBody.use { it.write(reply) }
        }
        server.start()
        return server
    }
}
