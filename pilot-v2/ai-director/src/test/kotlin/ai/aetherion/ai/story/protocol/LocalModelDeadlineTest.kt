package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.io.InterruptedIOException
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Whole-body and recovery waits share a finite role deadline, including the independent short roster extraction. */
class LocalModelDeadlineTest {
    @Test
    fun aSlowDrippingBodyIsBoundedByTotalTimeAndCannotTriggerRecovery() {
        LocalModelStub().use { stub ->
            stub.respond = ::slowBody
            val recovery = transport(stub, 180)
            val started = System.nanoTime()
            assertThrows(IOException::class.java) { recovery.execute("private".toByteArray()) }
            assertTrue((System.nanoTime() - started) / 1_000_000 < 1000)
            assertEquals(1, stub.requests.size)
            assertEquals(0, recovery.retries)
        }
    }

    @Test
    fun recoveryCannotExtendTheRemainingRoleBudgetOrRosterLimit() {
        val settings = LocalStoryRequest(StoryRole.ARCHITECT, ObjectMapper().readTree("""{"openingRosterQuery":true}"""))
        assertEquals(8000, settings.readTimeout)
        LocalModelStub().use { stub ->
            stub.respond = { exchange ->
                stub.reply(exchange, if (exchange.requestMethod == "POST") 503 else 200, """{"data":[]}""")
            }
            val recovery = transport(stub, 220)
            val started = System.nanoTime()
            assertThrows(IOException::class.java) { recovery.execute("private".toByteArray()) }
            assertTrue((System.nanoTime() - started) / 1_000_000 < 1000)
            assertEquals(1, stub.requests.count { it.method == "POST" })
            assertEquals(0, recovery.retries)
        }
    }

    @Test
    fun cancellationDuringReadinessPreservesTheFlagAndPreventsInferenceRetry() {
        LocalModelStub().use { stub ->
            val waiting = CountDownLatch(1)
            val failure = AtomicReference<Throwable>()
            val interrupted = AtomicReference<Boolean>()
            stub.respond = { exchange ->
                stub.reply(exchange, if (exchange.requestMethod == "POST") 503 else 200, """{"data":[]}""")
                if (exchange.requestMethod == "GET") waiting.countDown()
            }
            val recovery = transport(stub, 3000)
            val worker = Thread {
                try {
                    recovery.execute("private".toByteArray())
                } catch (caught: Throwable) {
                    failure.set(caught)
                    interrupted.set(Thread.currentThread().isInterrupted)
                }
            }
            worker.start()
            assertTrue(waiting.await(2, TimeUnit.SECONDS))
            worker.interrupt()
            worker.join(2000)
            assertTrue(failure.get() is InterruptedIOException)
            assertEquals(true, interrupted.get())
            assertEquals(1, stub.requests.count { it.method == "POST" })
            assertEquals(0, recovery.retries)
        }
    }

    private fun slowBody(exchange: com.sun.net.httpserver.HttpExchange) {
        exchange.sendResponseHeaders(200, 0)
        runCatching {
            exchange.responseBody.use { out ->
                repeat(20) {
                    out.write(32)
                    out.flush()
                    Thread.sleep(60)
                }
            }
        }
        exchange.close()
    }

    private fun transport(stub: LocalModelStub, budgetMs: Int) = LocalModelRecovery(
        URI("http://127.0.0.1:${stub.port}/v1/chat/completions"),
        "stub",
        null,
        90000,
        LocalModelBudget(budgetMs),
        {},
    )
}
