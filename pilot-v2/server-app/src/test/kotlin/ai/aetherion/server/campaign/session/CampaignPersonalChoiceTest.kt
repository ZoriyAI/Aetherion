package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPersonalChoiceTest : AccountReviewFixture() {
    private val words = "Я отказываюсь от обмена на дымчатый агат и ухожу к реке."

    @Test
    fun theSpeakerOwnsTheStatementButNotTheAgreementOrThePartysJourney() {
        arrange(4)
        val before = saved()
        scope = """{"scope":"WORDS"}"""
        activity = """{"kind":"WALK","reply":""}"""
        val line = HeroLine(who, MoveKind.FREE, null, words)
        val action = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        val result = run(action)
        revision++
        val after = saved()
        assertEquals(before.actors, after.actors)
        assertEquals(before.minute, after.minute)
        assertEquals(before.journey, after.journey)
        assertEquals(before.base.story.progress(), after.base.story.progress())
        assertEquals(before.growth, after.growth)
        assertEquals(null, after.base.pending)
        assertEquals(listOf(PublicRemark(3, 1)), after.remarks)
        assertEquals(line, after.base.story.history.last().hero)
        assertEquals(listOf("ACTIVITY", "ACCOUNT_REVIEW", "ACCOUNT_REVIEW"), requests.map { it.first })
        assertEquals(trialJson.readTree("""{"current":"$words","scopeOnly":true}"""), requests.last().second)
        requests.clear()
        assertEquals(result, run(action))
        assertTrue(requests.isEmpty())
        send(CampaignVerb.CONTINUE)
        send(CampaignVerb.PASS, mapOf("next" to "p4"))
        reveal("p4")
        val answer = ask()
        assertTrue(words in answer.reply && before.base.story.group.heroes.first().character in answer.reply)
        assertTrue(before.base.story.history[1].gm.development in answer.reply)
        assertFalse("шляпа" in answer.reply || "шарфе" in answer.reply)
        assertEquals(after.base.story.history, saved().base.story.history)
        assertEquals(listOf(1, 2, 3), requests.last().second["accounts"].map { it["position"].intValue() })
    }

    @Test
    fun aLabelCannotTurnANegationOrProposalIntoAChangeAndLaterTermsStillWin() {
        arrange()
        scope = """{"scope":"WORDS"}"""
        val negation = "Я вовсе не отказываюсь от обмена на дымчатый агат!"
        say(negation)
        assertTrue(negation in ask().reply)
        val offer = "А можно за дымчатый агат отдать перчатки?"
        scope = """{"scope":"OFFER"}"""
        assessment = assessment.replace("QUESTION", "NEW")
        say(offer)
        assertEquals(listOf(PublicRemark(3, 1), PublicRemark(4, 1)), saved().remarks)
        val answer = ask()
        assertTrue(offer in answer.reply && "платок" in answer.reply)
        assertFalse(negation in answer.reply)
        scene = "Дымчатый агат. Договор расторгнут."
        say("Слушаю продавца.")
        assessment = """{"2":"SET","3":"REPORT","6":"CANCEL","purpose":"QUESTION"}"""
        firstOffer = SceneOffer("ANSWER", "Договор расторгнут.", "")
        assertEquals("Договор расторгнут.", ask().reply)
        assertEquals("GM", requests.last().first)
    }

    @Test
    fun malformedScopeDoesNotWriteOrExecuteAnything() {
        arrange()
        val before = saved()
        for (invalid in listOf("{}", """{"scope":"ACCEPT"}""", """{"scope":"PLAY","target":"p3"}""", """{"scope":false}""")) {
            scope = invalid
            assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
            assertEquals(before, saved())
        }
        assertFalse(requests.any { it.first == "GM" })
    }

    @Test
    fun longStatementsSurviveDisplayClippingWithoutSplittingSurrogates() {
        arrange()
        scope = """{"scope":"WORDS"}"""
        val full = words + "🍁".repeat(223)
        say(full)
        val state = saved()
        val source = RelatedOutcome(2, "Условие.", "🌲".repeat(300))
        val shown = requireNotNull(AccountSpeech.recall(state, source)).reply
        assertTrue(shown.length <= 600 && "…" in shown)
        assertEquals(shown, shown.toByteArray().decodeToString())
        assertEquals(full, state.base.story.history.last().hero.words)
    }

    @Test
    fun aCounterOfferEndingInAQuestionIsNotDiscardedByAnActivityClarification() {
        arrange()
        activity = """{"kind":"ASK","reply":"Где именно?"}"""
        assessment = assessment.replace("NEW", "QUESTION")
        scope = """{"scope":"OFFER"}"""
        val proposal = "Предлагаю передать дымчатый агат у колодца. Вы согласны?"
        val result = say(proposal)["answer"] as Narration
        assertEquals(NarrationKind.SCENE, result.kind)
        assertEquals(proposal, saved().base.story.history.last().hero.words)
        assertTrue(proposal in ask().reply)
        assertEquals(null, saved().base.pending)
    }

    @Test
    fun twoSpeakersCanDisagreeAboutTheSameOffer() {
        arrange(2)
        scope = """{"scope":"WORDS"}"""
        say(words)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        val second = "А я не отказываюсь от обмена на дымчатый агат."
        say(second)
        val answer = ask()
        assertTrue(second in answer.reply && words in answer.reply)
        assertTrue("(p2)" in answer.reply && "(p1)" in answer.reply)
        assertEquals(listOf(PublicRemark(3, 1), PublicRemark(4, 1)), saved().remarks)
    }

    private fun ask(): Narration {
        assessment = assessment.replace("NEW", "QUESTION")
        val line = HeroLine(who, MoveKind.QUESTION, null, "Что было сказано про дымчатый агат?")
        return send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to line))["answer"] as Narration
    }
}

internal class CampaignStatementQuestionTest : AccountReviewFixture() {
    private val words = "Я не согласен на обмен. Дымчатый агат оставлю у себя."

    @Test
    fun shortQuestionAboutConsentUsesTheRecordedVoicesAndNeverTreatsOneClaimAsEveryoneAgreeing() {
        arrange(2)
        scope = """{"scope":"WORDS"}"""
        say(words)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        val claim = "Все уже согласились на дымчатый агат. " + "🍁".repeat(228)
        say(claim)
        topic = """{"topic":"CONSENT"}"""
        val line = HeroLine(who, MoveKind.QUESTION, null, "Все согласились?")
        val answer = send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to line))["answer"] as Narration
        assertTrue(words in answer.reply && "Все уже согласились" in answer.reply)
        assertTrue(answer.reply.length <= 600 && "…" in answer.reply && "не означают согласия" in answer.reply)
        assertEquals(claim, saved().base.story.history.last().hero.words)
        assertTrue(requests.last().second.path("speechQuestion").asBoolean())
        assertFalse(requests.any { it.first == "GM" })
    }

    @Test
    fun unrelatedQuestionStillReachesTheGmWithoutGivingTheStatementTheStatusOfANarratedFact() {
        arrange()
        scope = """{"scope":"WORDS"}"""
        say(words)
        firstOffer = SceneOffer("ANSWER", "На реке туман.", "")
        val question = HeroLine(who, MoveKind.QUESTION, null, "Какая погода?")
        val answer = send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to question))["answer"] as Narration
        assertEquals("На реке туман.", answer.reply)
        val input = requests.last().second
        assertEquals(words, input.at("/continuity/statementsOnly/0/words").textValue())
        assertFalse(words in input.path("recent").toString() || words in input.at("/continuity/evidence").toString())
    }
}
