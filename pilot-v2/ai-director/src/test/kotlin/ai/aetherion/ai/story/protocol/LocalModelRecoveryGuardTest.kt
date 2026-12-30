package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException

/** Bad requests, valid completed responses and malformed responses cannot authorize transport resubmission. */
class LocalModelRecoveryGuardTest {
    @Test
    fun absentZeroAndValidRecoverySettingsAreStrictlyParsed() {
        assertEquals(0, modelRecoveryMillis(null))
        assertEquals(0, modelRecoveryMillis("0"))
        assertEquals(90000, modelRecoveryMillis("90000"))
        assertEquals(120000, modelRecoveryMillis("120000"))
        listOf("", "-1", "+1", "1.5", " 1", "120001", "9999999999999999", "01", "0000").forEach {
            assertThrows(IllegalArgumentException::class.java) { modelRecoveryMillis(it) }
        }
    }

    @Test
    fun disablingRecoveryKeepsOneInferenceAndNoReadinessPoll() {
        LocalModelStub().use { stub ->
            stub.respond = { stub.reply(it, 503, "private") }
            val samples = mutableListOf<StoryMeasurement>()
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 0, measure = { samples += it })
            assertThrows(IOException::class.java) { adapter.propose(StoryRole.GM, "{}") }
            assertEquals(1, stub.requests.size)
            assertEquals(0, samples.single().transportRetries)
        }
    }

    @Test
    fun all4xxAndRedirectsKeepTheExistingArgumentFailureContractWithoutRecovery() {
        for (status in listOf(400, 401, 403, 404, 409, 429, 301, 302, 307, 308)) {
            LocalModelStub().use { stub ->
                stub.respond = {
                    it.responseHeaders.add("Location", "/v1/models")
                    stub.reply(it, status, "private")
                }
                val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = {})
                assertThrows(IllegalArgumentException::class.java) { adapter.propose(StoryRole.GM, "{}") }
                assertEquals(1, stub.requests.size)
            }
        }
    }

    @Test
    fun malformedCompletedAndOversizedRepliesNeverStartReadiness() {
        for (body in listOf("not json", "{}", "x".repeat(65537))) {
            LocalModelStub().use { stub ->
                stub.respond = { stub.reply(it, 200, body) }
                val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = {})
                assertThrows(Exception::class.java) { adapter.propose(StoryRole.GM, "{}") }
                assertEquals(1, stub.requests.size)
            }
        }
    }

    @Test
    fun aWrongModelAndUnavailableReadinessCannotAuthorizeAnyRetry() {
        LocalModelStub().use { stub ->
            stub.respond = { exchange ->
                if (exchange.requestMethod == "POST") {
                    stub.reply(exchange, 503, "private")
                } else {
                    stub.reply(exchange, 200, """{"data":[{"id":"another-model"}]}""")
                }
            }
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 80, measure = {})
            val started = System.nanoTime()
            assertThrows(IOException::class.java) { adapter.propose(StoryRole.GM, "{}") }
            assertEquals(1, stub.requests.count { it.method == "POST" })
            assertTrue((System.nanoTime() - started) / 1_000_000 < 2000)
        }
    }
}
