package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.URI

/** Actual isolated HTTP exchanges must supply bounded recovery evidence without modifying request bytes or normal output. */
class LocalModelRecoveryMetricsTest {
    @Test
    fun recoveredRequestMeasuresFirstPostReadinessAndRetryWithNoPrivateData() {
        LocalModelStub().use { stub ->
            install(stub)
            val samples = mutableListOf<ModelRecoveryDiagnostic>()
            val policy = transport(stub, samples)
            val payload = "private prompt".toByteArray()
            assertArrayEquals(LocalModelStub.COMPLETION.toByteArray(), policy.execute(payload))
            val final = samples.last()
            assertEquals(
                listOf(ModelRecoveryEvent.WAITING, ModelRecoveryEvent.RETRYING, ModelRecoveryEvent.RECOVERED),
                samples.map {
                    it.event
                },
            )
            assertEquals(ModelRecoveryFailure(ModelRecoveryReason.HTTP_STATUS, 503), final.firstFailure)
            assertNull(final.finalFailure)
            assertTrue(requireNotNull(final.firstPostMs) >= 20)
            assertTrue(requireNotNull(final.readinessMs) >= 100)
            assertEquals(2, final.readinessPolls)
            assertEquals(ModelReadinessOutcome.READY, final.readinessOutcome)
            assertTrue(requireNotNull(final.retryMs) >= 20)
            assertEquals(1, samples.map { it.requestId }.distinct().size)
            assertArrayEquals(payload, stub.requests.last().body)
            val log = samples.joinToString("\n", transform = ::modelRecoveryLog)
            listOf("private", "Bearer", "stub", "127.0.0.1", "choices", "http://").forEach { assertTrue(it !in log) }
            assertTrue("first_status=503" in log && "readiness_polls=2" in log && "retry_ms=" in log)
        }
    }

    @Test
    fun secondFailureRetainsTheFirstStatusAndMeasuresFailedRetryWithoutThirdPost() {
        LocalModelStub().use { stub ->
            install(stub, 502)
            val samples = mutableListOf<ModelRecoveryDiagnostic>()
            val policy = transport(stub, samples)
            val failure = assertThrows(LocalModelStatus::class.java) { policy.execute("private".toByteArray()) }
            assertEquals(502, failure.status)
            assertEquals(ModelRecoveryFailure(ModelRecoveryReason.HTTP_STATUS, 503), samples.last().firstFailure)
            assertEquals(ModelRecoveryFailure(ModelRecoveryReason.HTTP_STATUS, 502), samples.last().finalFailure)
            assertEquals(ModelRecoveryEvent.UNAVAILABLE, samples.last().event)
            assertNotNull(samples.last().retryMs)
            assertEquals(2, stub.requests.count { it.method == "POST" })
            assertEquals(1, policy.retries)
        }
    }

    @Test
    fun readinessDeadlinePreservesOriginalFailureAndRecordsWaitWithoutInventedRetryTime() {
        LocalModelStub().use { stub ->
            stub.respond = { stub.reply(it, 503, "private unavailable") }
            val samples = mutableListOf<ModelRecoveryDiagnostic>()
            val policy = transport(stub, samples, 80)
            assertThrows(IOException::class.java) { policy.execute("private".toByteArray()) }
            val final = samples.last()
            assertEquals(ModelReadinessOutcome.DEADLINE, final.readinessOutcome)
            assertEquals(503, final.firstFailure?.status)
            assertTrue(requireNotNull(final.readinessMs) >= 40)
            assertEquals(stub.requests.count { it.method == "GET" }, final.readinessPolls)
            assertNull(final.retryMs)
            assertEquals(0, policy.retries)
            assertEquals(1, stub.requests.count { it.method == "POST" })
        }
    }

    @Test
    fun successfulFirstPostKeepsNormalOutputAndDoesNotInventARecovery() {
        LocalModelStub().use { stub ->
            val samples = mutableListOf<ModelRecoveryDiagnostic>()
            val policy = transport(stub, samples)
            assertArrayEquals(LocalModelStub.COMPLETION.toByteArray(), policy.execute("private".toByteArray()))
            assertTrue(samples.isEmpty())
            assertEquals(0, policy.retries)
            assertEquals(listOf("POST"), stub.requests.map { it.method })
        }
    }

    private fun transport(stub: LocalModelStub, samples: MutableList<ModelRecoveryDiagnostic>, recoveryMs: Int = 1000) = LocalModelRecovery(
        URI("http://127.0.0.1:${stub.port}/v1/chat/completions"),
        "stub",
        "Bearer private-key",
        recoveryMs,
        LocalModelBudget(3000),
        diagnose = { samples += it },
    )

    private fun install(stub: LocalModelStub, retryStatus: Int = 200) {
        stub.respond = { exchange ->
            if (exchange.requestMethod == "GET") {
                stub.reply(exchange, 200, LocalModelStub.MODELS)
            } else {
                Thread.sleep(25)
                val first = stub.requests.count { it.method == "POST" } == 1
                stub.reply(exchange, if (first) 503 else retryStatus, if (first) "private error" else LocalModelStub.COMPLETION)
            }
        }
    }
}
