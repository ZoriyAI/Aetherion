package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.ServerSocket
import java.net.URI
import java.util.concurrent.atomic.AtomicReference

/** Only exact healthy model identity can authorize resubmission; restart evidence and diagnostics remain bounded. */
class LocalModelReadinessTest {
    @Test
    fun connectRefusalCanWaitForAProviderStartingOnTheSameLoopbackPort() {
        val port = ServerSocket(0).use { it.localPort }
        val provider = AtomicReference<LocalModelStub>()
        val policy = LocalModelRecovery(
            URI("http://127.0.0.1:$port/v1/chat/completions"),
            "stub",
            null,
            1800,
            LocalModelBudget(3000),
            { if (it == ModelRecoveryEvent.WAITING) provider.set(LocalModelStub(port)) },
        )
        try {
            policy.execute("private".toByteArray())
            assertEquals(listOf("GET", "GET", "POST"), provider.get().requests.map { it.method })
            assertEquals(1, policy.retries)
        } finally {
            provider.get()?.close()
        }
    }

    @Test
    fun invalidUnauthorizedRedirectedAndOversizedReadinessNeverResubmitInference() {
        for ((status, body) in listOf(401 to "private", 307 to "private", 200 to "not json", 200 to "x".repeat(65537))) {
            assertReadinessRejected(status, body)
        }
    }

    private fun assertReadinessRejected(status: Int, body: String) {
        LocalModelStub().use { stub ->
            installRejectedReadiness(stub, status, body)
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = {})
            assertThrows(IOException::class.java) { adapter.propose(StoryRole.GM, "{}") }
            assertEquals(1, stub.requests.count { it.method == "POST" })
            assertEquals(1, stub.requests.count { it.method == "GET" })
        }
    }

    private fun installRejectedReadiness(stub: LocalModelStub, status: Int, body: String) {
        stub.respond = { exchange ->
            if (exchange.requestMethod == "POST") {
                stub.reply(exchange, 503, "private")
            } else {
                stub.reply(exchange, status, body)
            }
        }
    }

    @Test
    fun actualRetryEventsAreClosedCodesWithoutRequestKeyModelOrProviderText() {
        LocalModelStub().use { stub ->
            stub.respond = { exchange ->
                when {
                    stub.requests.size == 1 -> stub.reply(exchange, 503, "private provider message")
                    exchange.requestMethod == "GET" -> stub.reply(exchange, 200, LocalModelStub.MODELS)
                    else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
                }
            }
            val events = mutableListOf<ModelRecoveryEvent>()
            val policy = LocalModelRecovery(
                URI("http://127.0.0.1:${stub.port}/v1/chat/completions"),
                "stub",
                "Bearer private-key",
                1000,
                LocalModelBudget(3000),
                { events += it },
            )
            policy.execute("private request".toByteArray())
            assertEquals(listOf(ModelRecoveryEvent.WAITING, ModelRecoveryEvent.RETRYING, ModelRecoveryEvent.RECOVERED), events)
            assertTrue(events.toString().none { it.isLowerCase() })
            assertEquals(1, policy.retries)
        }
    }
}
