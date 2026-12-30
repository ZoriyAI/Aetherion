package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** A server that is stopping can still advertise its model briefly after cancelling an inference. */
class LocalModelRestartRaceTest {
    @Test
    fun aSingleReadyAdvertisementFollowedByDowntimeCannotSpendTheOnlyRetry() {
        LocalModelStub().use { stub ->
            simulateShutdown(stub)
            val samples = mutableListOf<StoryMeasurement>()
            val adapter = LocalStoryAdapter(stub.port, "stub", null, recoveryMs = 3000, measure = { samples += it })
            assertEquals("private-reply", adapter.propose(StoryRole.ACTIVITY, "{}"))
            assertEquals(listOf("POST", "GET", "GET", "GET", "GET", "POST"), stub.requests.map { it.method })
            assertArrayEquals(stub.requests.first().body, stub.requests.last().body)
            assertEquals(1, samples.single().transportRetries)
        }
    }

    private fun simulateShutdown(stub: LocalModelStub) {
        var polls = 0
        stub.respond = { exchange ->
            when {
                exchange.requestMethod == "GET" -> {
                    polls++
                    val models = if (polls == 2) """{"data":[]}""" else LocalModelStub.MODELS
                    stub.reply(exchange, 200, models)
                }
                polls < 4 -> stub.reply(exchange, 503, "closing")
                else -> stub.reply(exchange, 200, LocalModelStub.COMPLETION)
            }
        }
    }
}
