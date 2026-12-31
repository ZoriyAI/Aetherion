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
internal abstract class SessionModelHttpFixture : CampaignPartyFixture() {
    protected val requests = mutableListOf<JsonNode>()
    protected open val recallOnRequest: Int? = null
    protected val server by lazy { modelServer(requests, recallOnRequest) }
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACCOUNT_REVIEW -> """{"scope":"PLAY"}"""
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> LocalStoryAdapter(server.address.port, "session-context-test", null, measure = {}).propose(role, context)
            else -> super.gm.propose(role, context)
        }
    }

    protected fun question(words: String) = send(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, words)),
    )
}

internal class SeatReplyHttpTest : SessionModelHttpFixture() {
    override val recallOnRequest = 3

    @Test
    fun `personal reply survives another seat speaking and a new session without entering the curtain`() {
        server.start()
        try {
            assemble(2)
            question("ЛИЧНОЕ СЛОВО")
            val personal = requireNotNull(saved().seatReplies).getValue("p1")
            val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
            assertEquals(setOf("revision", "phase", "seat"), curtain.keys)
            reveal("p2")
            question("Что известно мне?")
            assertFalse(requests.last().toString().contains(VISIBLE_OFFER))
            assertEquals(personal, saved().seatReplies?.get("p1"))
            send(CampaignVerb.CONTINUE)
            send(CampaignVerb.PASS, mapOf("next" to "p1"))
            reveal("p1")
            question("Какое предложение я слышала?")
            val context = trialJson.readTree(requests.last().at("/messages/1/content").asText())
            assertFalse(context.toString().contains(VISIBLE_OFFER))
            assertTrue(context.required("offerPersonalRecall").booleanValue())
            assertEquals("Прежний ответ вам: $VISIBLE_OFFER", saved().base.answer?.reply)
            assertEquals(personal, saved().seatReplies?.get("p1"))
            assertFalse(context.toString().contains("ЛИЧНОЕ СЛОВО"))
            assertFalse(context.has("priorAnswerBeforeBreak"))
        } finally {
            server.stop(0)
        }
    }
}

internal class CampaignSessionModelRequestTest : SessionModelHttpFixture() {
    @Test
    fun `dispatcher continuation and SQLite reopen deliver the persisted fact to the actual model HTTP request`() {
        server.start()
        try {
            assemble(1)
            question("ЛИЧНЫЙ ТЕКСТ ИГРОКА ДО ПАУЗЫ")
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
            assertEquals(setOf("reply"), context.required("priorAnswerBeforeBreak").fieldNames().asSequence().toSet())
            assertEquals(VISIBLE_OFFER, context.at("/priorAnswerBeforeBreak/reply").textValue())
            assertFalse(context.toString().contains("ЛИЧНЫЙ ТЕКСТ ИГРОКА ДО ПАУЗЫ"))
            val instruction = request.at("/messages/0/content").asText()
            assertTrue(instruction.contains("подтверждённое сервером продолжение предыдущего сеанса этой игры"))
            assertTrue(instruction.contains("не продвигает время мира"))
            assertTrue(instruction.contains("цитата прежнего ответа ведущего"))
            assertTrue(instruction.contains("не подтверждает согласие героя"))
            assertFalse(instruction.contains(VISIBLE_OFFER))
            question("А теперь что видно?")
            assertNoPriorAnswer(requests.last())
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun `handoff and other campaign never receive the displayed private answer in actual HTTP requests`() {
        server.start()
        try {
            assemble(2)
            question("ЛИЧНЫЙ ТЕКСТ ИГРОКА ДО ПАУЗЫ")
            send(CampaignVerb.CONTINUE)
            val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
            assertEquals(setOf("revision", "phase", "seat"), curtain.keys)
            reveal("p2")
            question("Что говорили раньше?")
            assertNoPriorAnswer(requests.last())
            assertFalse(requests.last().toString().contains(VISIBLE_OFFER))

            val other = ai.aetherion.domain.CampaignId("other-resume-answer")
            run(newCommand(0, CampaignVerb.CREATE, group), other)
            run(newCommand(1, CampaignVerb.ACCEPT), other)
            val otherQuestion = mapOf("confirmed" to false, "line" to HeroLine("p1", MoveKind.QUESTION, null, "Где мы?"))
            run(newCommand(2, CampaignVerb.SPEAK, otherQuestion), other)
            assertNoPriorAnswer(requests.last())
            assertFalse(requests.last().toString().contains(VISIBLE_OFFER))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun `immediate FREE after continuation cannot receive the private quote`() {
        server.start()
        try {
            assemble(1)
            question("ЛИЧНЫЙ ТЕКСТ ИГРОКА ДО ПАУЗЫ")
            send(CampaignVerb.CONTINUE)
            say("Осматриваю мост.")
            assertEquals("FREE", trialJson.readTree(requests.last().at("/messages/1/content").asText()).at("/current/kind").textValue())
            assertNoPriorAnswer(requests.last())
            assertFalse(requests.last().toString().contains(VISIBLE_OFFER))
        } finally {
            server.stop(0)
        }
    }

    private fun newCommand(expected: Long, verb: CampaignVerb, input: Any = emptyMap<String, String>()) =
        CampaignCommand(expected.toString().padStart(32, '0'), expected, "p1", verb, trialJson.valueToTree(input))

    private fun assertNoPriorAnswer(request: JsonNode) {
        val context = trialJson.readTree(request.at("/messages/1/content").asText())
        assertFalse(context.has("priorAnswerBeforeBreak"))
        assertFalse(context.has("answeredBeforeBreak"))
    }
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
private fun modelServer(requests: MutableList<JsonNode>, recall: Int?): HttpServer {
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/v1/chat/completions") { exchange ->
        requests.add(trialJson.readTree(exchange.requestBody))
        val context = trialJson.readTree(requests.last().at("/messages/1/content").asText())
        val answer = if (requests.size == recall) {
            SceneOffer("MY_LAST_REPLY", "", "")
        } else if (context.at("/current/kind").asText() == "QUESTION") {
            Narration(NarrationKind.ANSWER, VISIBLE_OFFER, "")
        } else {
            Narration(NarrationKind.SCENE, "Свет отражается в воде.", "На мосту тихо.")
        }
        val content = trialJson.writeValueAsString(answer)
        val response = trialJson.writeValueAsBytes(
            mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to content)))),
        )
        exchange.sendResponseHeaders(200, response.size.toLong())
        exchange.responseBody.use { it.write(response) }
    }
    return server
}

private const val VISIBLE_OFFER = "Резчик предлагает вырезать замену сломанному крылу; герой ещё не ответил."
