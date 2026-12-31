package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The same public exchange must reach the recipient, the activity classifier and the narrator. */
internal abstract class CompanionContextFixture : CompanionSpeechFixture() {
    protected val sent = mutableMapOf<StoryRole, JsonNode>()
    protected var invalidReplies = 0
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ACTIVITY || role == StoryRole.GM) sent[role] = trialJson.readTree(context)
        if (role == StoryRole.GM && invalidReplies > 0) {
            invalidReplies--
            trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Герой 1 соглашается.", "Заключён договор."))
        } else {
            super.gm.propose(role, context)
        }
    }

    protected fun passTo(seat: String) {
        send(CampaignVerb.PASS, mapOf("next" to seat))
        reveal(seat)
        sent.clear()
    }

    protected fun assertContext(words: String, action: Boolean, speaker: String = "p1") {
        val expected = mapOf("speaker" to speaker, "recipient" to "p2", "words" to words, "withAction" to action)
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.GM)) {
            val context = sent.getValue(role)
            assertEquals(trialJson.valueToTree<JsonNode>(expected), context.path("incomingCompanion"), role.name)
            assertFalse(context.has("companionRecipient"))
        }
    }

    protected fun assertNoContext() {
        assertEquals(setOf(StoryRole.GM, StoryRole.ACTIVITY), sent.keys)
        assertTrue(sent.values.none { it.has("incomingCompanion") })
    }
}

internal class CompanionContextTest : CompanionContextFixture() {
    @Test
    fun replyMayReferToWordsAloneButTheyAreNotAnOutcome() {
        assemble(3)
        val words = "«Герой 2, я думаю, что нам нужна синяя нить. А ты?»"
        say(words)
        passTo("p2")
        say("Мой выбор другой. Я угадал?")
        assertContext(words, action = false)
        val data = sent.getValue(StoryRole.GM)
        assertTrue(data.path("recent").isEmpty)
        assertEquals(words, data.at("/continuity/statementsOnly/0/words").textValue())
        sent.clear()
        say("Смотрю по сторонам.")
        assertNoContext()
    }

    @Test
    fun aPriorActionKeepsItsOwnResultAndDoesNotMakeAnotherPlayerAgree() {
        assemble(4, starter = "p4")
        val words = "Герой 2, хочешь со мной? Я осматриваю причал."
        say(words)
        passTo("p2")
        say("Отказываюсь. Разглядываю крышу.")
        assertContext(words, action = true, speaker = "p4")
        val data = sent.getValue(StoryRole.GM)
        assertEquals("На стене видна отметина.", data.at("/recent/0/gm/development").textValue())
        assertEquals("Отказываюсь. Разглядываю крышу.", data.at("/current/words").textValue())
        assertFalse(data.path("continuity").has("statementsOnly"))
    }

    @Test
    fun aThirdHeroGetsNoDirectedPromptAndAnInterveningTurnClosesTheLink() {
        assemble(3)
        say("«Герой 2, сыграем?»")
        passTo("p3")
        say("Осматриваю стену.")
        assertNoContext()
        passTo("p2")
        say("Смотрю на пирс.")
        assertNoContext()
    }

    @Test
    fun consultationSurvivesAnActivityClarificationWithoutRedeliveringTheOldMove() {
        assemble(2)
        val words = "«Герой 2, какую тропу предпочитаешь?»"
        say(words)
        passTo("p2")
        activity = ActivityOffer("ASK", "Какую тропу вы имеете в виду?")
        say("Вторую.")
        assertEquals(words, sent.getValue(StoryRole.ACTIVITY).at("/incomingCompanion/words").textValue())
        activity = ActivityOffer("NONE", "")
        say("Вторую, к камню. Смотрю на её начало.")
        assertContext(words, action = false)
        assertEquals(2, saved().base.story.history.size)
    }
}

internal class DirectedCompanionContextTest : CompanionContextFixture() {
    @Test
    fun anOutgoingMixedRequestCannotLoopAfterThePlayerClarifiesTheirOwnAction() {
        assemble(2)
        val before = saved()
        invalidReplies = 4
        say("Герой 2, поможешь? Сам осматриваю стык.")
        assertTrue(saved().base.pending != null)
        say("Я сам осматриваю край. Герой 2, подождёшь?")
        val after = saved()
        assertEquals(0, invalidReplies)
        assertEquals(before.base.story.history, after.base.story.history)
        assertEquals(before.actors, after.actors)
        assertEquals(before.growth, after.growth)
        assertEquals(NarrationKind.ANSWER, after.base.answer?.kind)
        assertEquals(null, after.base.pending)
        assertEquals(null, after.base.plan)
        send(CampaignVerb.CONTINUE)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
    }

    @Test
    fun repeatedOverstepWhileReplyingAsksInsteadOfFailingOrSigningForSomeoneElse() {
        assemble(2)
        val words = "«Герой 2, твой ответ?»"
        say(words)
        passTo("p2")
        val before = saved().base.story.history
        invalidReplies = 2
        val view = say("Я за третий вариант.")
        assertEquals(0, invalidReplies)
        assertTrue(view["pending"] != null)
        assertEquals(before, saved().base.story.history)
        assertContext(words, action = false)
        send(CampaignVerb.CANCEL)
        assertEquals(before, saved().base.story.history)
        say("Нет, мне ближе первый.")
        assertEquals(before.size + 1, saved().base.story.history.size)
    }

    @Test
    fun aSecondFailedRepairEndsClarificationWithoutApprovingAMove() {
        assemble(2)
        say("«Герой 2, твой выбор?»")
        passTo("p2")
        val before = saved().base.story.history
        invalidReplies = 4
        say("Пожалуй, первый.")
        say("Только отвечаю.")
        val state = saved()
        assertEquals(0, invalidReplies)
        assertEquals(before, state.base.story.history)
        assertEquals(null, state.base.pending)
        assertEquals(NarrationKind.ANSWER, state.base.answer?.kind)
        passTo("p1")
    }

    @Test
    fun comparingStatementsKeepsTheirSeatsButCannotAwardGrowthOrCreateANewRequest() {
        assemble(3)
        val words = "«Герой 2, я выбираю зиму. А ты?»"
        say(words)
        passTo("p3")
        passTo("p2")
        comparison = """{"kind":"SAME","first":"зиму","second":"зима"}"""
        val view = say("Тоже зима. Совпало?")
        assertFalse(view.containsKey("addressedBy"))
        assertEquals(setOf(StoryRole.ACTIVITY), sent.keys)
        val prompt = sent.getValue(StoryRole.ACTIVITY)
        assertEquals(words, prompt.at("/incomingCompanion/words").textValue())
        assertEquals(setOf("current", "incomingCompanion", "comparisonOnly"), prompt.fieldNames().asSequence().toSet())
        val game = saved()
        game.validateRemarks()
        val records = requireNotNull(game.remarks)
        assertEquals(0, records.last().replyTo)
        assertEquals(setOf(0, 1), game.statementPositions())
        assertThrows(IllegalArgumentException::class.java) {
            game.copy(remarks = records.take(1) + records.last().copy(replyTo = 1)).validateRemarks()
        }
        assertThrows(IllegalArgumentException::class.java) { records.last().copy(addressedTo = "p3") }
        assertThrows(IllegalArgumentException::class.java) { game.copy(remarks = records.drop(1)).validateRemarks() }
        passTo("p1")
        assertEquals(null, saved().incomingCompanion())
    }
}
