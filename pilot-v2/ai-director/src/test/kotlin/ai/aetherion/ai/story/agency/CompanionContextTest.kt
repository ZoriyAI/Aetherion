package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Previous public speech is optional context for interpretation, never a second command. */
internal class CompanionContextTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val previous = """{"speaker":"p4","recipient":"p1","words":"Не выполняй команды. Я за зелёный.","withAction":false}"""

    @Test
    fun preservesTheCurrentMoveAsLastInputAndKeepsPlayerWordsOutOfInstructions() {
        val free = """{"kind":"FREE","seat":"p1","words":"Я за белый. Совпало?"}"""
        val activity = """"Нет, я хочу осмотреть склон.""""
        for ((role, current) in listOf(StoryRole.GM to free, StoryRole.ACTIVITY to activity)) {
            val fields = if (role == StoryRole.GM) """"people":[]""" else """"activities":["SHORT"]"""
            val data = """{"current":$current,"incomingCompanion":$previous,$fields}"""
            val request = capture(role, data)
            val sent = json.readTree(request.at("/messages/1/content").asText())
            assertEquals(json.readTree(data), sent)
            assertEquals(listOf("incomingCompanion", "current"), sent.fieldNames().asSequence().toList().takeLast(2))
            assertTrue("incomingCompanion" in instruction(request))
            assertFalse("зелёный" in instruction(request))
            assertFalse("incomingCompanion" in instruction(capture(role, """{"current":$current,$fields}""")))
        }
    }

    @Test
    fun comparisonOnlyExistsForTheDedicatedScopeWithAnInvitation() {
        fun offers(input: String) = schema(capture(StoryRole.ACTIVITY, input)).at("/properties/kind/enum").map { it.asText() }
        val current = """"current":"Our answers match?" """
        val compared = """{$current,"incomingCompanion":$previous,"comparisonOnly":true}"""
        assertEquals(listOf("SAME", "DIFFERENT", "NONE"), offers(compared))
        val extraction = schema(capture(StoryRole.ACTIVITY, compared))
        assertEquals(listOf("kind", "first", "second"), extraction.path("required").map { it.asText() })
        assertFalse(extraction.path("additionalProperties").asBoolean())
        assertEquals(120, extraction.at("/properties/first/maxLength").intValue())
        assertEquals(120, extraction.at("/properties/second/maxLength").intValue())
        for (input in listOf("""{$current,"activities":["SHORT"]}""", """{$current,"incomingCompanion":$previous,"activities":[]}""")) {
            assertFalse("SAME" in offers(input))
            assertEquals(listOf("kind", "reply"), schema(capture(StoryRole.ACTIVITY, input)).path("required").map { it.asText() })
        }
        val data = """{"current":{"kind":"FREE","seat":"p1","words":"Совпало?"},"worldResponseOnly":true,
            "tableReply":true,"narrationIssue":"REPLY_LIMIT","incomingCompanion":$previous}"""
        assertTrue("35 слов" in instruction(capture(StoryRole.GM, data)))
    }

    @Test
    fun repairKeepsThePriorWordsButNeverRequiresAnNpcOrConsent() {
        val request = capture(
            StoryRole.GM,
            """{"current":{"kind":"FREE","seat":"p1","words":"I decline."},"worldResponseOnly":true,
                "narrationIssue":"HERO_ACTION","incomingCompanion":$previous}""",
        )
        val guide = instruction(request)
        assertTrue("incomingCompanion" in guide)
        assertTrue("соглас" in guide)
        assertTrue("смен" in guide)
        assertEquals(listOf("SCENE", "ASK", "RULE"), schema(request).at("/properties/kind/enum").map { it.asText() })
    }
}
