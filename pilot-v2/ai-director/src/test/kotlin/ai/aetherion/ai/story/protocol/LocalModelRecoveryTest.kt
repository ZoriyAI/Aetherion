package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path

/** Recovery resubmits exactly one unfinished inference body, never a campaign command, for every story role. */
class LocalModelRecoveryTest {
    @Test
    fun transientStatusReadinessAndOneIdenticalRetryApplyToEveryRole() {
        for (role in StoryRole.entries) {
            LocalModelStub().use { stub ->
                installRecovery(stub)
                val samples = mutableListOf<StoryMeasurement>()
                val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = { samples += it })
                assertEquals("private-reply", adapter.propose(role, "{}"))
                assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
                assertArrayEquals(stub.requests.first().body, stub.requests.last().body)
                assertEquals(2, samples.single().calls)
                assertEquals(1, samples.single().transportRetries)
                assertTrue(samples.single().completed)
            }
        }
    }

    @Test
    fun readinessAndRetryKeepTheSameAuthorizationAndOrigin() {
        LocalModelStub().use { stub ->
            installRecovery(stub)
            val folder = Files.createDirectories(Path.of(System.getProperty("aetherion.root"), "ai-director/build/retained-model-tests"))
            val key = Files.createTempFile(folder, "fixture-key-", ".txt")
            Files.writeString(key, "fixture-only-key")
            val adapter = LocalStoryAdapter(stub.port, "stub", key.toString(), recoveryMs = 1000, measure = {})
            assertEquals("private-reply", adapter.propose(StoryRole.GM, "{}"))
            assertTrue(stub.requests.all { it.authorization == "Bearer fixture-only-key" })
            assertEquals(listOf("/v1/chat/completions", "/v1/models", "/v1/models", "/v1/chat/completions"), stub.requests.map { it.path })
        }
    }

    @Test
    fun aSecond5xxNeverStartsAnotherRecoveryOrThirdInference() {
        LocalModelStub().use { stub ->
            stub.respond = { exchange -> stub.reply(exchange, if (exchange.requestMethod == "GET") 200 else 503, LocalModelStub.MODELS) }
            val samples = mutableListOf<StoryMeasurement>()
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = { samples += it })
            assertThrows(IOException::class.java) { adapter.propose(StoryRole.ARCHITECT, "{}") }
            assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
            assertEquals(2, samples.single().calls)
            assertEquals(1, samples.single().transportRetries)
        }
    }

    @Test
    fun eofOnAnUnfinishedInferenceCanRecoverWithoutAnImplicitExtraPost() {
        LocalModelStub().use { stub ->
            stub.respond = { exchange ->
                when {
                    stub.requests.size == 1 -> exchange.close()
                    exchange.requestMethod == "GET" -> stub.reply(exchange, 200, LocalModelStub.MODELS)
                    else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
                }
            }
            assertEquals(
                "private-reply",
                LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = {
                }).propose(StoryRole.GM, "{}"),
            )
            assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
        }
    }

    @Test
    fun allFourTransientStatusesCanAuthorizeTheSingleRecovery() {
        for (status in listOf(500, 502, 503, 504)) {
            LocalModelStub().use { stub ->
                installRecovery(stub, status)
                val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 1000, measure = {})
                assertEquals("private-reply", adapter.propose(StoryRole.GM, "{}"))
                assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
            }
        }
    }

    private fun installRecovery(stub: LocalModelStub, status: Int = 503) {
        stub.respond = { exchange ->
            when {
                stub.requests.size == 1 -> stub.reply(exchange, status, "private provider failure")
                exchange.requestMethod == "GET" -> stub.reply(exchange, 200, LocalModelStub.MODELS)
                else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
            }
        }
    }
}
