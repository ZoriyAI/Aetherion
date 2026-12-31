package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A single public move can carry a request and still have an independently adjudicated result. */
internal class AddressedActionTest : CompanionSpeechFixture() {
    private var check = false
    private var nextScene: Narration? = null
    override val gm = StoryPort { role, context ->
        when {
            check && role == StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.RULE, "Попробовать?", ""))
            check && role == StoryRole.CHECK ->
                """{"skill":"PERCEPTION","ability":"WIS","dc":"10","onSuccess":"Под мостом виден гвоздь.","onFailure":"Туман закрывает мост."}"""
            role == StoryRole.GM && nextScene != null -> trialJson.writeValueAsString(nextScene)
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun mixedAnswerToClarificationSurvivesRestartAndKeepsTheWorldResult() {
        assemble(3)
        activity = ActivityOffer("ASK", "Кого зовёте?")
        assertTrue(say("Я хочу научить соседа игре.")["pending"] != null)
        activity = ActivityOffer("NONE", "")
        val words = "Герой 2. Обращаюсь только к тебе. Я выбираю среднюю метку и предлагаю тебе угадать."
        val line = HeroLine(who, MoveKind.FREE, null, words)
        val speech = cmd(CampaignVerb.SPEAK, mapOf("line" to line, "confirmed" to true))
        calls.clear()
        val result = run(speech)
        revision++
        assertEquals(result, run(speech))
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACTIVITY, StoryRole.GM), calls)
        assertFalse("addressedBy" in result)
        val game = saved()
        assertEquals("p2", game.remarks?.single()?.addressedTo)
        assertEquals("p1", game.base.active)
        assertNull(game.base.pending)
        val exchange = game.withPublicHistory(omitRemarks = true).base.story.history.single()
        assertEquals(line, exchange.hero)
        assertEquals("Вода убывает.", exchange.gm.reply)
        assertFalse("statementsOnly" in CampaignContinuity.project(game, line).fields)
        assertEquals(listOf(0), game.growth?.pending)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p1", reveal("p2")["addressedBy"])
        assertEquals("p1", run()["addressedBy"])
        assertEquals(listOf(exchange), run()["recent"])
        nextScene = Narration(NarrationKind.SCENE, "За поворотом скрипит лодка.", "На воде проступает тень весла.")
        val refusal = say("Я не собираюсь угадывать.")
        assertFalse("addressedBy" in refusal)
        assertEquals(nextScene, refusal["answer"])
        assertEquals(2, saved().base.story.history.size)
    }

    @Test
    fun rollFinishesOnceAndKeepsTheRequestButCancellationDoesNotPublishIt() {
        assemble(2)
        check = true
        val words = "Герой 2, подожди здесь! Я смотрю под мост."
        repeat(2) {
            assertTrue(say(words)["plan"] != null)
            assertNull(saved().remarks)
            if (it == 0) send(CampaignVerb.CANCEL)
        }
        faces += 19
        val roll = cmd(CampaignVerb.ROLL)
        val view = run(roll)
        revision++
        assertEquals(view, run(roll))
        assertTrue(faces.isEmpty())
        val state = saved()
        assertEquals("p2", state.remarks?.single()?.addressedTo)
        assertEquals("Под мостом виден гвоздь.", state.base.story.history.single().gm.reply)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p1", reveal("p2")["addressedBy"])
    }

    @Test
    fun clarificationWithDictatedPeriodSurvivesPendingRoll() {
        assemble(2)
        activity = ActivityOffer("ASK", "Кого зовёте?")
        assertTrue(say("Зову товарища.")["pending"] != null)
        activity = ActivityOffer("NONE", "")
        check = true
        assertTrue(say("Герой 2. Подожди здесь. Я смотрю под мост.")["plan"] != null)
        val pending = saved()
        assertNull(pending.remarks)
        assertEquals("p2", pending.pendingAddress)
        assertThrows(IllegalArgumentException::class.java) { pending.copy(pendingAddress = "p1").validateRemarks() }
        faces += 19
        send(CampaignVerb.ROLL)
        assertNull(saved().pendingAddress)
        assertEquals("p2", saved().remarks?.single()?.addressedTo)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p1", reveal("p2")["addressedBy"])
    }
}

/** Visibility follows the confirmed action and stays behind the handoff until reveal. */
internal class AddressedVisibilityTest : CompanionSpeechFixture() {
    @Test
    fun onlyTheAddresseeGetsTheLastRequestAndOnlyAfterReveal() {
        assemble(3)
        say("«Герой 2, с кем ты будешь говорить?»")
        assertNull(saved().growth)
        send(CampaignVerb.PASS, mapOf("next" to "p3"))
        assertFalse("addressedBy" in reveal("p3"))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p1", reveal("p2")["addressedBy"])
        say("Я осматриваю берег.")
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        assertFalse("addressedBy" in reveal("p1"))
    }

    @Test
    fun addressedRequestIsSharedOnlyAfterRestConfirmation() {
        assemble(2)
        activity = ActivityOffer("SHORT", "")
        val words = "Герой 2, расскажи о следах, пока я передохну."
        repeat(2) {
            val proposal = say(words)
            assertTrue(proposal["activity"] != null)
            assertFalse("pendingAddress" in proposal || "addressedBy" in proposal)
            assertNull(saved().remarks)
            if (it == 0) {
                send(CampaignVerb.CANCEL)
                assertNull(saved().pendingAddress)
            }
        }
        send(CampaignVerb.CONFIRM)
        assertEquals("p2", saved().remarks?.single()?.addressedTo)
        send(CampaignVerb.REST_FINISH)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p1", reveal("p2")["addressedBy"])
    }
}
