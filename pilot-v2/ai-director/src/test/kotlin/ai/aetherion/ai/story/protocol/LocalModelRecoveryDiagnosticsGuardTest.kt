package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.http.HttpTimeoutException

/** Diagnostic failures cannot authorize another dispatch, replace an exception or suppress a cancellation flag. */
class LocalModelRecoveryDiagnosticsGuardTest {
    @Test
    fun throwingBothSinksCannotBreakARecoveredExchange() {
        LocalModelStub().use { stub ->
            stub.respond = { exchange ->
                when {
                    stub.requests.size == 1 -> stub.reply(exchange, 503, "private")
                    exchange.requestMethod == "GET" -> stub.reply(exchange, 200, LocalModelStub.MODELS)
                    else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
                }
            }
            val policy = transport(stub, { throw IllegalStateException("private logger failure") }) {
                throw AssertionError("private sink failure")
            }
            assertArrayEquals(LocalModelStub.COMPLETION.toByteArray(), policy.execute("private".toByteArray()))
            assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
            assertEquals(1, policy.retries)
        }
    }

    @Test
    fun throwingSinksDoNotReplacePermanentStatusFailure() {
        LocalModelStub().use { stub ->
            stub.respond = { stub.reply(it, 501, "private") }
            val policy = transport(stub, { throw IllegalStateException("private") }) { throw AssertionError("private") }
            val failure = assertThrows(LocalModelStatus::class.java) { policy.execute("private".toByteArray()) }
            assertEquals(501, failure.status)
            assertEquals(1, stub.requests.size)
            assertEquals(0, policy.retries)
        }
    }

    @Test
    fun cancellationDuringReadinessStaysCancelledDespiteFailingSink() {
        LocalModelStub().use { stub ->
            stub.respond = { stub.reply(it, 503, "private") }
            val samples = mutableListOf<ModelRecoveryDiagnostic>()
            val policy = transport(stub, { if (it == ModelRecoveryEvent.WAITING) Thread.currentThread().interrupt() }) {
                samples += it
                throw IllegalStateException("private")
            }
            try {
                assertThrows(InterruptedIOException::class.java) { policy.execute("private".toByteArray()) }
                assertTrue(Thread.currentThread().isInterrupted)
                assertEquals(ModelRecoveryEvent.CANCELLED, samples.last().event)
                assertEquals(ModelRecoveryReason.CANCELLED, samples.last().finalFailure?.reason)
                assertEquals(503, samples.last().firstFailure?.status)
                assertEquals(ModelReadinessOutcome.CANCELLED, samples.last().readinessOutcome)
                assertEquals(0, samples.last().readinessPolls)
                assertNull(samples.last().retryMs)
                assertEquals(1, stub.requests.size)
            } finally {
                Thread.interrupted()
            }
        }
    }

    @Test
    fun knownEvidenceUsesClosedReasonsWhileArbitraryMessagesStayUnknown() {
        val cases = listOf(
            ConnectException("private") to ModelRecoveryReason.CONNECT_REFUSED,
            EOFException("private") to ModelRecoveryReason.EOF,
            SocketException("Connection reset") to ModelRecoveryReason.CONNECTION_RESET,
            SocketTimeoutException("private") to ModelRecoveryReason.DEADLINE,
            HttpTimeoutException("private") to ModelRecoveryReason.DEADLINE,
            InterruptedIOException("private") to ModelRecoveryReason.CANCELLED,
            SocketException("private") to ModelRecoveryReason.UNKNOWN,
            IOException("private") to ModelRecoveryReason.UNKNOWN,
        )
        for ((failure, reason) in cases) {
            val evidence = modelRecoveryFailure(IOException("private wrapper", failure))
            assertEquals(reason, evidence.reason)
            assertNull(evidence.status)
            assertFalse("private" in evidence.toString())
        }
    }

    private fun transport(stub: LocalModelStub, report: (ModelRecoveryEvent) -> Unit, diagnose: (ModelRecoveryDiagnostic) -> Unit) =
        LocalModelRecovery(
            URI("http://127.0.0.1:${stub.port}/v1/chat/completions"),
            "stub",
            null,
            1000,
            LocalModelBudget(3000),
            report,
            diagnose,
        )
}
