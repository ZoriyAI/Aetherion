package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpExchange
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong

/** Exercise the production roster adapter: short readiness probes may span more than its 8-second inference limit. */
class LocalRosterReadinessTest {
    @Test
    fun openingRosterRecoversWhenTheExactModelReturnsAfterEightSeconds() {
        LocalModelStub().use { stub ->
            val outage = RosterOutage(stub)
            stub.respond = outage::respond
            val samples = mutableListOf<StoryMeasurement>()
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = outage.recoveryMs, measure = { samples += it })
            val started = System.nanoTime()

            assertEquals("private-reply", adapter.propose(StoryRole.ARCHITECT, """{"openingRosterQuery":true}"""))

            val elapsedMs = (System.nanoTime() - started) / 1_000_000
            val requests = stub.requests.toList()
            assertRequests(requests)
            assertReadiness(outage, requests.count { it.method == "GET" }, elapsedMs)
            assertMeasurement(samples.single(), outage.readyAfterMs, elapsedMs)
        }
    }

    private fun assertRequests(requests: List<LocalModelStub.Request>) {
        val posts = requests.filter { it.method == "POST" }
        val probes = requests.filter { it.method == "GET" }
        assertEquals(2, posts.size)
        assertEquals("POST", requests.first().method)
        assertEquals("POST", requests.last().method)
        assertTrue(requests.drop(1).dropLast(1).all { it.method == "GET" })
        assertTrue(probes.size > 2, "Readiness must use repeated short probes")
        assertTrue(posts.all { it.path == "/v1/chat/completions" })
        assertTrue(probes.all { it.path == "/v1/models" && it.body.isEmpty() })
        assertTrue(requests.all { it.authorization == null })
        assertArrayEquals(posts.first().body, posts.last().body)
        val payload = ObjectMapper().readTree(posts.first().body)
        assertEquals("stub", payload.path("model").asText())
        assertEquals("ARCHITECT", payload.path("response_format").path("json_schema").path("name").asText())
    }

    private fun assertReadiness(outage: RosterOutage, probeCount: Int, elapsedMs: Long) {
        assertEquals(outage.probeElapsedMs.size, probeCount)
        assertEquals(probeCount, outage.probeDurationMs.size)
        assertTrue(outage.probeElapsedMs.dropLast(2).all { it < outage.readyAfterMs })
        assertTrue(outage.probeElapsedMs.takeLast(2).all { it >= outage.readyAfterMs })
        assertTrue(outage.probeElapsedMs.last() < outage.recoveryMs)
        assertTrue(outage.probeDurationMs.all { it < 2000 }, "No individual readiness reply may simulate the long outage")
        assertTrue(elapsedMs >= outage.readyAfterMs)
        assertTrue(elapsedMs < outage.recoveryMs + 2000L)
    }

    private fun assertMeasurement(sample: StoryMeasurement, readyAfterMs: Long, elapsedMs: Long) {
        assertEquals(StoryRole.ARCHITECT, sample.role)
        assertTrue(sample.completed)
        assertEquals(2, sample.calls)
        assertEquals(1, sample.transportRetries)
        assertEquals(8L, sample.promptTokens)
        assertEquals(2L, sample.completionTokens)
        assertTrue(sample.durationMs >= readyAfterMs)
        assertTrue(sample.durationMs <= elapsedMs)
    }

    private class RosterOutage(private val stub: LocalModelStub) {
        val readyAfterMs = 8500L
        val recoveryMs = 11500
        val probeElapsedMs = CopyOnWriteArrayList<Long>()
        val probeDurationMs = CopyOnWriteArrayList<Long>()
        private val unavailableSince = AtomicLong()

        fun respond(exchange: HttpExchange) {
            when {
                stub.requests.size == 1 -> unavailable(exchange)
                exchange.requestMethod == "GET" -> readiness(exchange)
                else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
            }
        }

        private fun unavailable(exchange: HttpExchange) {
            unavailableSince.set(System.nanoTime())
            stub.reply(exchange, 503, "fixture provider unavailable")
        }

        private fun readiness(exchange: HttpExchange) {
            val probeStarted = System.nanoTime()
            val elapsed = (probeStarted - unavailableSince.get()) / 1_000_000
            probeElapsedMs += elapsed
            val models = if (elapsed >= readyAfterMs) LocalModelStub.MODELS else """{"data":[{"id":"other-model"}]}"""
            stub.reply(exchange, 200, models)
            probeDurationMs += (System.nanoTime() - probeStarted) / 1_000_000
        }
    }
}
