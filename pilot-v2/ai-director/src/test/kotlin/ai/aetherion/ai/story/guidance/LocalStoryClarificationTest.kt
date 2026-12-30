package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalStoryClarificationTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val clarification = """"clarification":{"original":{"seat":"p1","kind":"FREE","thread":null,"words":"I examine the bridge."},
        "recent":[{"hero":{"seat":"p1","kind":"FREE","thread":null,"words":"I examine the bridge."},
        "gm":{"kind":"ASK","reply":"Which side?","development":""}}]}"""

    @Test
    fun clarificationGuidesBothModelsWithoutChangingOutputSchemasOrCurrentWords() {
        val activity = """{"current":"The underside.","activities":["SHORT","LONG"],$clarification}"""
        val gm = """{"current":{"kind":"FREE","words":"The underside."},$clarification}"""
        for ((role, context) in listOf(StoryRole.ACTIVITY to activity, StoryRole.GM to gm)) {
            val ordinary = capture(role, context.replace(",$clarification", ""))
            val continued = capture(role, context)
            assertEquals(schema(ordinary), schema(continued))
            assertEquals(
                "The underside.",
                if (role == StoryRole.GM) {
                    json.readTree(continued.at("/messages/1/content").asText()).at("/current/words").asText()
                } else {
                    json.readTree(continued.at("/messages/1/content").asText()).path("current").asText()
                },
            )
            val task = instruction(continued)
            assertTrue("clarification.original" in task)
            assertTrue("clarification.recent" in task)
            assertTrue("сменить намерение" in task)
            assertTrue("не совершённое действие" in task)
            assertFalse("clarification.original" in instruction(ordinary))
        }
    }

    @Test
    fun questionAndAccountAssessmentDoNotAcquireFreeActionContinuationInstructions() {
        val question = capture(StoryRole.GM, """{"current":{"kind":"QUESTION","words":"What is a save?"},$clarification}""")
        assertFalse("clarification.original" in instruction(question))
        val account = capture(StoryRole.ACCOUNT_REVIEW, """{"accounts":[],"current":"Why?","clarification":true}""")
        assertFalse("clarification.original" in instruction(account))
    }
}
