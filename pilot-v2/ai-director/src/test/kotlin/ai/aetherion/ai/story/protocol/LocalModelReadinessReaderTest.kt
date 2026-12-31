package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Shared JSON parsing must not share readiness documents or model identities between recovery operations. */
class LocalModelReadinessReaderTest {
    @Test
    fun concurrentReadinessDocumentsKeepTheirExactModelIdentities() {
        LocalModelStub().use { first ->
            LocalModelStub().use { second ->
                assertConcurrentRecovery(listOf(first to "first-model", second to "second-model"))
            }
        }
    }

    /** Runs independent model recoveries together, then checks each provider's complete bounded request sequence. */
    private fun assertConcurrentRecovery(providers: List<Pair<LocalModelStub, String>>) {
        val executor = Executors.newFixedThreadPool(2)
        try {
            val results = providers.map { (stub, model) ->
                installRecovery(stub, model)
                executor.submit<String> {
                    LocalStoryAdapter(stub.port, model, null, recoveryMs = 1000, measure = {})
                        .propose(StoryRole.GM, "{}")
                }
            }
            assertEquals(listOf("private-reply", "private-reply"), results.map { it.get(5, TimeUnit.SECONDS) })
            providers.forEach { (stub, _) ->
                assertEquals(listOf("POST", "GET", "GET", "POST"), stub.requests.map { it.method })
            }
        } finally {
            executor.shutdownNow()
        }
    }

    @Test
    fun anEarlierMatchingModelCannotAuthorizeAnotherModelRecovery() {
        LocalModelStub().use { stub ->
            installRecovery(stub, "first-model")
            val first = LocalStoryAdapter(stub.port, "first-model", null, recoveryMs = 1000, measure = {})
            assertEquals("private-reply", first.propose(StoryRole.GM, "{}"))
            val completedPosts = stub.requests.count { it.method == "POST" }
            installRecovery(stub, "first-model")
            val second = LocalStoryAdapter(stub.port, "second-model", null, recoveryMs = 1000, measure = {})
            assertThrows(IOException::class.java) { second.propose(StoryRole.GM, "{}") }
            assertEquals(completedPosts + 1, stub.requests.count { it.method == "POST" })
        }
    }

    /** The existing loopback fixture returns one transient inference failure before advertising its exact model. */
    private fun installRecovery(stub: LocalModelStub, model: String) {
        val firstRequest = stub.requests.size + 1
        stub.respond = { exchange ->
            when {
                stub.requests.size == firstRequest -> stub.reply(exchange, 503, "private provider failure")
                exchange.requestMethod == "GET" -> stub.reply(exchange, 200, """{"data":[{"id":"$model"}]}""")
                else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
            }
        }
    }
}
