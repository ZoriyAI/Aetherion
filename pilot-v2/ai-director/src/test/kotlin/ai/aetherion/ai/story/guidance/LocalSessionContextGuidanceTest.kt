package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Capture actual LocalStoryAdapter HTTP requests; no generated reply is used as a prose oracle. */
internal class LocalSessionContextGuidanceTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun `GM free question repair and activity requests carry table continuity without changing response schema`() {
        for ((role, kind) in listOf(StoryRole.GM to "FREE", StoryRole.GM to "QUESTION", StoryRole.ACTIVITY to "FREE")) {
            val plain = context(kind)
            val ordinary = capture(role, plain.toString())
            val resumed = plain.deepCopy().apply { putObject("sessionContext").put("continuedAtRevision", 12).put("worldMinute", 3) }
            val sent = capture(role, resumed.toString())
            assertEquals(schema(ordinary), schema(sent))
            assertEquals(resumed, json.readTree(sent.at("/messages/1/content").asText()))
            assertGuide(sent)
            if (role == StoryRole.GM) assertGuide(capture(role, resumed.put("answerOnly", true).toString()))
        }
    }

    @Test
    fun `absent null malformed and unrelated role contexts cannot invent a session boundary`() {
        val absent = context("FREE")
        assertFalse(instruction(capture(StoryRole.GM, absent.toString())).contains("sessionContext —"))
        val malformedValues = listOf(
            "null",
            "{}",
            """{"continuedAtRevision":0,"worldMinute":0}""",
            """{"continuedAtRevision":1,"worldMinute":-1}""",
            """{"continuedAtRevision":"1","worldMinute":0}""",
        )
        for (value in malformedValues) {
            val malformed = absent.deepCopy().apply { set<JsonNode>("sessionContext", json.readTree(value)) }
            assertFalse(instruction(capture(StoryRole.GM, malformed.toString())).contains("sessionContext —"))
        }
        val resumed = absent.deepCopy().apply { putObject("sessionContext").put("continuedAtRevision", 1).put("worldMinute", 0) }
        val guide = localStoryInstructions(StoryRole.ARCHITECT, LocalStorySchema.fields(StoryRole.ARCHITECT, resumed), resumed)
        assertFalse(guide.contains("sessionContext —"))
    }

    private fun context(kind: String): ObjectNode = json.createObjectNode().apply {
        putObject("current").put("kind", kind).put("words", "What happened before the table break?")
        putObject("world").put("opening", "A bridge in the fog.")
    }

    private fun assertGuide(request: JsonNode) {
        val guide = instruction(request)
        assertTrue(guide.contains("подтверждённое сервером продолжение предыдущего сеанса этой игры"))
        assertTrue(guide.contains("перерыв вне игрового мира"))
        assertTrue(guide.contains("не продвигает время мира"))
        assertTrue(guide.contains("Не выдумывай длительность перерыва"))
        assertTrue(guide.contains("доступные текущему игроку факты"))
    }
}
