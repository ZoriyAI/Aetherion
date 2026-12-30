package ai.aetherion.ai

import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.InetSocketAddress

class StoryMeasurementTest {
    @Test
    fun successAndFailureNeverLogDialogueOrInventMissingUsage() {
        val samples = mutableListOf<StoryMeasurement>()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val body = """{"choices":[{"finish_reason":"stop","message":{"content":"private-reply"}}],
            "usage":{"prompt_tokens":12,"completion_tokens":-3}}""".toByteArray()
        server.createContext("/") { request ->
            request.requestBody.readBytes()
            request.sendResponseHeaders(if (samples.isEmpty()) 200 else 503, body.size.toLong())
            request.responseBody.use { it.write(body) }
        }
        server.start()
        try {
            val adapter = LocalStoryAdapter(server.address.port, "test", null, recoveryMs = 0) { samples.add(it) }
            val ask = { adapter.propose(StoryRole.GM, """{"text":"private-request"}""") }
            assertEquals("private-reply", ask())
            assertThrows(IOException::class.java) { ask() }
            assertEquals(listOf(true, false), samples.map { it.completed })
            assertEquals(listOf(12L, null), samples.map { it.promptTokens })
            assertTrue(samples.all { it.completionTokens == null && it.durationMs >= 0 && it.role == StoryRole.GM })
            assertEquals(2, samples.sumOf { it.calls })
            assertEquals(0, samples.sumOf { it.transportRetries })
            assertFalse("private" in samples.toString())
        } finally {
            server.stop(0)
        }
    }
}
