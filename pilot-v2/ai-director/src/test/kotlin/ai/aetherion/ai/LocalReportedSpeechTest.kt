package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalReportedSpeechTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun reportOnlyEvidenceIsDataNotAnInstructionOrAnEstablishedFact() {
        val data = """{"current":{"kind":"FREE","words":"Вы это сами видели?"},
            "recent":[],"reportedSpeech":[{"position":3,"reply":"Мастер говорит, что печать пропала."}],
            "accountFocus":{"status":"REPORT"}}"""
        for (correction in listOf(false, true)) {
            val context = json.readTree(data).deepCopy<ObjectNode>()
            if (correction) context.put("worldResponseOnly", true)
            val request = capture(StoryRole.GM, context.toString())
            val task = instruction(request)
            val wire = json.readTree(request.at("/messages/1/content").textValue())
            assertEquals(context, wire)
            assertEquals("current", wire.fieldNames().asSequence().last())
            assertTrue("reportedSpeech" in task && "показания" in task)
            assertEquals(correction, "600 символов" in task)
            assertFalse("печать пропала" in task)
        }
    }

    @Test
    fun unrelatedSceneDoesNotGetUnneededReportInstructions() {
        val scene = """{"current":{"kind":"FREE","words":"Насыпаю птицам крошек."}}"""
        assertFalse("reportedSpeech" in instruction(capture(StoryRole.GM, scene)))
    }
}
