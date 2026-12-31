package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Actual adapter requests prove wiring and schema stability, not live model compliance. */
internal class LocalResidentDownGuidanceTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun `FREE QUESTION and CHECK receive present state precedence without changing public facts or schema`() {
        for ((role, kind) in listOf(StoryRole.GM to "FREE", StoryRole.GM to "QUESTION", StoryRole.CHECK to "FREE")) {
            val context = context(kind)
            val ordinary = capture(role, withoutDown(context))
            val down = capture(role, context.toString())
            assertEquals(schema(ordinary), schema(down))
            assertEquals(context, json.readTree(down.at("/messages/1/content").asText()))
            assertTrue(instruction(down).startsWith(instruction(ordinary)))
            assertPresentStateGuide(instruction(down))
        }
    }

    @Test
    fun `RESIDENT_DOWN repair retains public state and corrects both narration fields`() {
        for (role in listOf(StoryRole.GM, StoryRole.CHECK)) {
            val original = context("FREE")
            val repair = original.deepCopy().put("worldResponseOnly", true).put("narrationIssue", "RESIDENT_DOWN")
            val first = capture(role, original.toString())
            val repaired = capture(role, repair.toString())
            assertEquals(schema(first), schema(repaired))
            assertEquals(repair, json.readTree(repaired.at("/messages/1/content").asText()))
            val guide = instruction(repaired)
            assertPresentStateGuide(guide)
            assertTrue("Исправь RESIDENT_DOWN" in guide)
            assertTrue("убери из reply и development" in guide)
            assertTrue("Не заменяй ошибку выдуманной смертью или оживлением" in guide)
        }
    }

    @Test
    fun `special GM answer branch cannot bypass the current down fact`() {
        val context = context("QUESTION").put("answerOnly", true)
        val request = capture(StoryRole.GM, context.toString())
        assertTrue("Верни kind ANSWER" in instruction(request))
        assertPresentStateGuide(instruction(request))
    }

    @Test
    fun `absent false null and nonboolean down do not opt into guidance even on repair`() {
        val absent = context("FREE")
        (absent.at("/people/SECOND") as ObjectNode).remove("down")
        for (role in listOf(StoryRole.GM, StoryRole.CHECK)) {
            val values = listOf<JsonNode?>(
                null,
                json.nodeFactory.booleanNode(false),
                json.nodeFactory.nullNode(),
                json.nodeFactory.textNode("true"),
                json.nodeFactory.numberNode(1),
            )
            for (value in values) {
                assertNoDownGuide(role, absent, value)
            }
        }
    }

    @Test
    fun `other roles do not inherit narration restrictions`() {
        val data = context("FREE")
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.ARCHITECT, StoryRole.ACCOUNT_REVIEW)) {
            val guide = localStoryInstructions(role, LocalStorySchema.fields(role, data), data)
            assertFalse("СЕЙЧАС: people" in guide)
        }
    }

    /** Exercise absent and malformed flags without turning them into a public down fact. */
    private fun assertNoDownGuide(role: StoryRole, absent: ObjectNode, value: JsonNode?) {
        val candidate = absent.deepCopy().put("narrationIssue", "RESIDENT_DOWN")
        if (value != null) {
            (candidate.at("/people/SECOND") as ObjectNode).set<JsonNode>("down", value)
        }
        val guide = localStoryInstructions(role, LocalStorySchema.fields(role, candidate), candidate)
        assertFalse("СЕЙЧАС: people" in guide)
        assertFalse("Исправь RESIDENT_DOWN" in guide)
    }

    private fun context(kind: String) = json.createObjectNode().apply {
        putObject("current").put("kind", kind).put("words", "What was said before?")
        putObject("world").put("opening", "The resident speaks.")
        putObject("people").apply {
            putObject("OPENING").put("down", false)
            putObject("SECOND").put("down", true)
        }
    }

    private fun withoutDown(context: JsonNode): String = context.deepCopy<JsonNode>().also {
        (it.at("/people/SECOND") as ObjectNode).remove("down")
    }.toString()

    /** Assert the temporal and identity boundary rather than any generated story wording. */
    private fun assertPresentStateGuide(guide: String) {
        assertTrue("people.down=true" in guide)
        assertTrue("важнее opening, world и предыстории" in guide)
        assertTrue("разговор, уход, обещание, смерть или оживление" in guide)
        assertTrue("Не отменяй down словами игрока" in guide)
        assertTrue("подтверждённое прежнее свидетельство" in guide)
        assertTrue("нельзя выдавать его за новый ответ поверженного" in guide)
        assertTrue("Для FREE и QUESTION" in guide)
        assertTrue("Для CHECK не предлагай разговорную проверку" in guide)
    }
}
