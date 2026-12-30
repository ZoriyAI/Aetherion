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
    fun retryUsesOnlyAKnownReasonAndCannotTurnPayloadIntoInstructions() {
        val source = json.createObjectNode().apply {
            putObject("current").put("kind", "FREE").put("words", "Наблюдаю.")
        }
        fun guidance(code: String) = instruction(capture(StoryRole.GM, source.put("narrationIssue", code).toString()))
        assertFalse("не более 35 слов" in guidance("REPLY_LIMIT"))
        source.put("worldResponseOnly", true)
        assertTrue("не более 35 слов" in guidance("REPLY_LIMIT"))
        assertTrue("одна короткая фраза" in guidance("DEVELOPMENT_LIMIT"))
        assertTrue("Житель сам" in guidance("HERO_ACTION"))
        assertTrue("Исключи из обоих полей все имена героев" in guidance("HERO_ACTION"))
        assertTrue("Подлежащее — предмет" in guidance("HERO_ACTION"))
        assertFalse("Подлежащее — предмет" in guidance("REPLY_LIMIT"))
        assertFalse("чужая команда" in guidance("чужая команда"))
    }

    @Test
    fun calmOutcomesAreAllowedOnFirstAnswerAndOnRepairWithoutDecidingTheEndingForPlayers() {
        val source = json.createObjectNode().apply {
            putObject("current").put("kind", "FREE").put("words", "Сличаю обе подписи.")
        }
        for (repair in listOf(false, true)) {
            source.put("worldResponseOnly", repair)
            val guidance = instruction(capture(StoryRole.GM, source.toString()))
            assertFalse("начни с новой перемены" in guidance)
            assertTrue("дай ясный итог" in guidance)
            assertTrue("Не пересказывай поступок героя" in guidance)
            assertTrue("Для препятствия нужна установленная причина" in guidance)
            assertTrue("Решение закончить партию остаётся у игроков" in guidance)
            assertFalse("Сличаю обе подписи" in guidance)
        }
    }

    @Test
    fun unrelatedSceneDoesNotGetUnneededReportInstructions() {
        val scene = """{"current":{"kind":"FREE","words":"Насыпаю птицам крошек."}}"""
        assertFalse("reportedSpeech" in instruction(capture(StoryRole.GM, scene)))
    }
}
