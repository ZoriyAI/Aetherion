package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Real adapter HTTP requests prove instruction wiring, not live-model or human acceptance. */
internal class LocalAgencyResolutionRequestTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val modes = listOf(false to false, false to true, true to false, true to true)

    @Test
    fun declinedHistoryAnswersTheDirectQuestionWithoutOfferingAnotherQuest() {
        val context = json.createObjectNode()
        context.putObject("current").put("kind", "QUESTION").put("seat", "p1").put("words", "От чего я отказалась?")
        context.putObject("world").put("side", "Искать ключи")
        context.putObject("declinedHistory").put("CENTRAL", "Осмотреть улицу")
        context.putArray("declinedBySpeaker").add("CENTRAL")
        for (retry in listOf(false, true)) {
            if (retry) context.put("answerOnly", true)
            val request = capture(StoryRole.GM, context.toString())
            val guide = instruction(request)
            assertTrue("declinedHistory" in guide && "не предлагай" in guide)
            assertTrue("hero.seat" in guide && "инициативу" in guide)
            assertEquals(context, json.readTree(request.at("/messages/1/content").asText()))
        }
    }

    @Test
    fun emptyRecentDoesNotEraseThePublicOpeningOrCreateSharedPromises() {
        val context = json.createObjectNode()
        context.putObject("current").put("kind", "QUESTION").put("seat", "p1").put("words", "Что мы уже видели и обещали?")
        context.putObject("world").put("opening", "У окна виден красный флаг.")
        context.putArray("recent")
        context.putObject("continuity").put("publicHistorySize", 0)
        context.putObject("newsTopics")
        val request = capture(StoryRole.GM, context.toString())
        val task = instruction(request)
        assertEquals(context, json.readTree(request.at("/messages/1/content").asText()))
        assertTrue("world.opening" in task)
        assertTrue("Пустой recent" in task)
        assertTrue("localChange" in task)
        assertTrue("обещани" in task)
    }

    @Test
    fun `only a rejected free hero action ends with a focused world response correction`() {
        for ((heroAction, repair) in modes) {
            val context = json.createObjectNode()
            context.putObject("current").put("kind", "FREE").put("seat", "p2").put("words", "Встану и позову её отца.")
            context.put("worldResponseOnly", repair)
            context.put("narrationIssue", if (heroAction) "HERO_ACTION" else "REPEATED_EXCHANGE")
            context.putArray("playerIntentions").add("Жду у очага.")
            val request = capture(StoryRole.GM, context.toString())
            val task = instruction(request)
            assertEquals(context, json.readTree(request.at("/messages/1/content").asText()))
            assertEquals(heroAction && repair, task.endsWith("Для ASK и RULE оставь development пустым."))
            if (heroAction && repair) {
                assertTrue(task.lastIndexOf("Начни reply сразу с реакции жителя") > task.lastIndexOf("playerIntentions"))
                assertTrue("Не пересказывай current.words даже как причину" in task)
                assertFalse("В development ровно одно простое предложение" in task)
            }
        }
    }

    @Test
    fun `free narration can resolve established conditions without assuming success or failure`() {
        for ((completed, repair) in modes) {
            val outcome = if (completed) "Условие выполнено." else "Условие пока не выполнено."
            val context = json.createObjectNode()
            context.putObject("current").put("kind", "FREE").put("seat", "p1").put("words", "Что изменилось?")
            context.putObject("group").putObject("worldTerms").put("locale", "RU")
            context.putArray("recent").addObject().putObject("gm").put("kind", "SCENE").put("development", outcome)
            context.putObject("continuity").putArray("evidence").addObject().put("outcome", outcome)
            context.put("worldResponseOnly", repair)
            val request = capture(StoryRole.GM, context.toString())
            val task = instruction(request)
            assertEquals(context, json.readTree(request.at("/messages/1/content").asText()))
            assertFalse("Условие игрока ещё не выполнено." in task)
            assertFalse("Предложение ещё не исполнено." in task)
            assertTrue("Не считай условие невыполненным вопреки подтверждённому исходу" in task)
            assertTrue("Если известные условия уже выполнены, дай ясный итог" in task)
            assertTrue("Новый выбор игрока остаётся за ним, житель решает за себя" in task)
            assertTrue("Для риска, боя, проверки, изменения ресурсов или места — RULE без исхода" in task)
            assertTrue("Решение закончить партию остаётся у игроков" in task)
        }
    }

    @Test
    fun `private question and answer repair never stage a conversation or invent witness testimony`() {
        for ((continuity, repair) in modes) {
            val context = json.createObjectNode()
            context.putObject("current").put("kind", "QUESTION").put("seat", "p1").put("words", "Что мне уже известно?")
            if (continuity) context.putObject("continuity").putArray("evidence")
            if (repair) context.put("answerOnly", true)
            val request = capture(StoryRole.GM, context.toString())
            val task = instruction(request)
            assertEquals(context, json.readTree(request.at("/messages/1/content").asText()))
            assertTrue("Личный QUESTION обращён к ведущему, не к жителю" in task)
            assertTrue("Герой не произносит current.words вслух в мире" in task)
            assertTrue("Не двигай время и сцену и не придумывай новый ответ свидетеля" in task)
            assertTrue("Напомни только доступные игроку подтверждённые сведения" in task)
            assertTrue("development" in task)
            assertFalse("Только current.words происходит сейчас" in task)
        }
    }
}
