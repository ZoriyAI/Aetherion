package ai.aetherion.server

import ai.aetherion.ai.LocalStoryAdapter
import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

/** Dispatcher, SQLite reload and the real adapter compose the request; only response transport is synthetic. */
internal class CampaignSessionModelRequestTest : CampaignPartyFixture() {
    private val requests = mutableListOf<JsonNode>()
    private val server = modelServer(requests)
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACCOUNT_REVIEW -> """{"scope":"PLAY"}"""
            StoryRole.GM -> LocalStoryAdapter(server.address.port, "session-context-test", null, measure = {}).propose(role, context)
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun `dispatcher continuation and SQLite reopen deliver the persisted fact to the actual model HTTP request`() {
        server.start()
        try {
            assemble(1)
            question("Что видно?")
            assertFalse(trialJson.readTree(requests.last().at("/messages/1/content").asText()).has("sessionContext"))
            send(CampaignVerb.CONTINUE)
            val marker = requireNotNull(saved().sessionContext)
            val calls = requests.size
            run()
            assertEquals(calls, requests.size)
            question("Что было до перерыва за столом?")
            val request = requests.last()
            val context = trialJson.readTree(request.at("/messages/1/content").asText())
            assertSessionContext(context, marker)
            val instruction = request.at("/messages/0/content").asText()
            assertTrue(instruction.contains("подтверждённое сервером продолжение предыдущего сеанса этой игры"))
            assertTrue(instruction.contains("не продвигает время мира"))
        } finally {
            server.stop(0)
        }
    }

    private fun question(words: String) = send(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, words)),
    )
}

/** JSON integer storage width is not part of the contract; key set, integer type and value are. */
internal fun assertSessionContext(context: JsonNode, expected: SessionContext) {
    val marker = context.required("sessionContext")
    assertEquals(setOf("continuedAtRevision", "worldMinute"), marker.fieldNames().asSequence().toSet())
    assertTrue(marker.required("continuedAtRevision").isIntegralNumber)
    assertTrue(marker.required("worldMinute").isIntegralNumber)
    assertEquals(expected.continuedAtRevision, marker.required("continuedAtRevision").longValue())
    assertEquals(expected.worldMinute, marker.required("worldMinute").longValue())
}

/** The mock endpoint never inspects words to decide a response; this test verifies request composition. */
private fun modelServer(requests: MutableList<JsonNode>): HttpServer = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
    createContext("/v1/chat/completions") { exchange ->
        requests.add(trialJson.readTree(exchange.requestBody))
        val content = trialJson.writeValueAsString(Narration(NarrationKind.ANSWER, "Над мостом тихо.", ""))
        val response = trialJson.writeValueAsBytes(
            mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to content)))),
        )
        exchange.sendResponseHeaders(200, response.size.toLong())
        exchange.responseBody.use { it.write(response) }
    }
}
