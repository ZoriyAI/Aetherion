package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class AccountReviewFixture : CampaignPartyFixture() {
    protected val requests = mutableListOf<Pair<String, JsonNode>>()
    protected val cue = "Показываю дымчатый агат и жду ответа."
    protected var assessment = """{"2":"SET","3":"REPORT","1":"SET","purpose":"NEW"}"""
    protected var topic = """{"topic":"OTHER"}"""
    protected var scope = """{"scope":"PLAY"}"""
    protected var activity = """{"kind":"NONE","reply":""}"""
    protected var scene = "Тихо."
    protected var firstOffer: SceneOffer? = null
    override val gm = StoryPort { role, context ->
        requests += role.name to trialJson.readTree(context)
        when {
            role == StoryRole.ACCOUNT_REVIEW && requests.last().second.path("speechQuestion").asBoolean() -> topic
            role == StoryRole.ACCOUNT_REVIEW && requests.last().second.path("scopeOnly").asBoolean() -> scope
            role.name == "ACCOUNT_REVIEW" -> assessment
            role == StoryRole.ACTIVITY -> activity
            role == StoryRole.GM -> {
                val offer = firstOffer ?: SceneOffer("SCENE", "Кивок.", scene)
                firstOffer = null
                trialJson.writeValueAsString(offer)
            }
            else -> super.gm.propose(role, context)
        }
    }

    protected fun arrange(count: Int = 1) {
        assemble(count)
        for (term in listOf("Нужна шляпа.", "Теперь нужен платок.", "Шёпот о шарфе не подтверждён.")) {
            scene = "Дымчатый агат. $term"
            say("Слушаю рассказ.")
        }
        assertFalse(requests.any { it.first == "ACCOUNT_REVIEW" })
        scene = "Продавец указывает на платок."
        requests.clear()
    }
}

internal class CampaignAccountReviewTest : AccountReviewFixture() {
    @Test
    fun chronologicalSourceWinsOverJsonOrderAndReceiptDoesNotReopenTheDecision() {
        arrange()
        val history = saved().base.story.history
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, cue)))
        val view = run(command)
        revision++
        assertEquals(listOf("ACTIVITY", "ACCOUNT_REVIEW", "ACCOUNT_REVIEW", "GM"), requests.map { it.first })
        val review = requests[1].second
        assertEquals(setOf("accounts", "current"), review.fieldNames().asSequence().toSet())
        assertEquals(cue, review["current"].textValue())
        assertEquals(listOf(1, 2, 3), review["accounts"].map { it["position"].intValue() })
        assertFalse("Слушаю рассказ" in review.toString())
        val prompt = requests.last().second
        assertEquals(2, prompt.at("/accountFocus/position").intValue())
        assertEquals(history[1].gm.development, prompt.at("/accountFocus/development").textValue())
        assertFalse("шляпа" in prompt.toString() || "шарфе" in prompt.toString())
        assertEquals(view, run(command))
        assertEquals(4, requests.size)
        assertEquals(history, saved().base.story.history.dropLast(1))
    }

    @Test
    fun answerAnEchoedQuestionFromTheSourceWithoutInventingAnActionOrAnExchange() {
        arrange()
        val before = saved().base.story
        activity = """{"kind":"ASK","reply":"Что нужно?"}"""
        assessment = """{"3":"REPORT","2":"SET","1":"SET","purpose":"QUESTION"}"""
        val answer = say("Что нужно за дымчатый агат?")["answer"] as Narration
        assertEquals(Narration(NarrationKind.ANSWER, before.history[1].gm.development, ""), answer)
        assertEquals(listOf("ACTIVITY", "ACCOUNT_REVIEW", "ACCOUNT_REVIEW"), requests.map { it.first })
        assertTrue(requests[1].second.path("clarification").asBoolean())
        assertTrue(requests.last().second.path("scopeOnly").asBoolean())
        assertEquals(before, saved().base.story)
        assertEquals(null, saved().base.pending)
    }

    @Test
    fun keepClarificationWhenAnActionIsUnclearOrOnlyHearsayIsAvailable() {
        arrange()
        activity = """{"kind":"ASK","reply":"Как именно?"}"""
        for (purpose in listOf("ACTION", "QUESTION")) {
            val label = if (purpose == "ACTION") "SET" else "REPORT"
            assessment = """{"1":"$label","2":"$label","3":"REPORT","purpose":"$purpose"}"""
            assertEquals(NarrationKind.ASK, (say("Отдаю дымчатый агат?")["answer"] as Narration).kind)
        }
        assertEquals(3, saved().base.story.history.size)
        assertFalse(requests.any { it.first == "GM" })
    }

    @Test
    fun newAnswerToRepeatedQuestionKeepsTheVerifiedAccountInFocus() {
        arrange()
        val history = saved().base.story.history
        activity = """{"kind":"ASK","reply":"Что показываете?"}"""
        val first = say("Показываю одну из вещей.")
        assertEquals(NarrationKind.ASK, (first["answer"] as Narration).kind)
        requests.clear()
        val result = say(cue)
        val prompt = requests.single { it.first == "GM" }.second
        assertEquals(2, prompt.at("/accountFocus/position").intValue())
        assertEquals(history[1].gm.development, prompt.at("/accountFocus/development").textValue())
        assertFalse("шляпа" in prompt.toString() || "шарфе" in prompt.toString())
        assertEquals(null, result["pending"])
        assertEquals(history, saved().base.story.history.dropLast(1))
    }

    @Test
    fun cancellationCanBeReplacedButNotOverturnedByHearsay() {
        arrange()
        assessment = """{"3":"REPORT","1":"SET","2":"CANCEL","purpose":"NEW"}"""
        say(cue)
        val first = requests.last().second.path("accountFocus")
        assertEquals("CANCEL", first["status"].textValue())
        assertEquals(2, first["position"].intValue())
        assessment = """{"3":"SET","1":"SET","2":"CANCEL","purpose":"NEW"}"""
        say(cue)
        assertEquals(3, requests.last().second.at("/accountFocus/position").intValue())
    }

    @Test
    fun neitherHearsayNorUnrelatedTextIsAnAgreement() {
        arrange()
        assessment = """{"1":"OTHER","2":"OTHER","3":"OTHER","purpose":"NEW"}"""
        say(cue)
        assertFalse(requests.last().second.has("accountFocus"))
        assertTrue("шляпа" in requests.last().second.toString())
        assessment = """{"1":"REPORT","2":"REPORT","3":"REPORT","purpose":"NEW"}"""
        say(cue)
        assertEquals("""{"status":"REPORT"}""", requests.last().second["accountFocus"].toString())
        assertFalse("шляпа" in requests.last().second.toString())
    }
}

internal class CampaignAccountTermsTest : AccountReviewFixture() {
    @Test
    fun continuingCannotInventADeadlineButANewProposalCanChangeTheConversation() {
        arrange()
        assessment = assessment.replace("NEW", "RESUME")
        val before = saved()
        scene = "Все обязаны собраться через три минуты."
        assertThrows(StorageFailure.Unavailable::class.java) { say(cue) }
        assertEquals(before, saved())
        scene = ""
        val resumed = say(cue)["answer"] as Narration
        assertTrue(requests.last().second.path("resumeAccount").asBoolean())
        assertEquals(before.base.story.history[1].gm.development, resumed.development)
        assertEquals(resumed, saved().base.story.history.last().gm)
        scene = "Ветер стих."
        repeat(9) { say("Смотрю на небо.") }
        assessment = """{"2":"SET","3":"REPORT","4":"SET","purpose":"NEW"}"""
        scene = "Продавец согласился принять ленту."
        val changed = say("Предлагаю вместо платка ленту за дымчатый агат.")["answer"] as Narration
        assertEquals(4, requests.last().second.at("/accountFocus/position").intValue())
        assertFalse(requests.last().second.has("resumeAccount"))
        assertEquals(scene, changed.development)
    }

    @Test
    fun aReminderCannotStartACheckAndANewOfferCanBeClarifiedBeforeItIsRecorded() {
        arrange()
        val before = saved()
        val denied = SceneOffer("RULE", "Нужно разрешение, чтобы отказаться.", "")
        assessment = assessment.replace("NEW", "RESUME")
        firstOffer = denied
        assertThrows(StorageFailure.Unavailable::class.java) { say(cue) }
        assertEquals(before, saved())
        assessment = assessment.replace("RESUME", "NEW")
        firstOffer = denied.copy(development = "Согласие уже получено.")
        scene = "Продавец принимает отказ."
        val answer = say("Я отказываюсь от обмена на дымчатый агат.")["answer"] as Narration
        assertEquals(scene, answer.development)
        assertEquals(null, saved().base.plan)
        assertEquals(before.base.story.history.size + 1, saved().base.story.history.size)
        assertTrue(requests.last().second.path("worldResponseOnly").asBoolean())
        assertTrue(requests.none { it.first == "CHECK" })
    }

    @Test
    fun repeatedPersonalRefusalAndOldTermsAreNotAWorldResponseEvenAfterTheEventLeavesRecentHistory() {
        arrange()
        val old = saved().base.story.history[1].gm.development
        scene = "Ветер стих."
        repeat(9) { say("Смотрю на небо.") }
        val words = "Я отказываюсь от обмена на дымчатый агат."
        firstOffer = SceneOffer("SCENE", words, old)
        scene = "Продавец убирает товар."
        val answer = say(words)["answer"] as Narration
        assertEquals(scene, answer.development)
        val second = requests.last().second
        assertTrue(second.path("worldResponseOnly").asBoolean())
        assertEquals(old, second.at("/accountFocus/development").textValue())
        assertEquals("REPEATED_EXCHANGE", second.path("narrationIssue").asText())
        assertEquals(words, second.at("/current/words").textValue())
        assertFalse(second.has("recent") || second.has("consequences"))
        assertEquals(answer, saved().base.story.history.last().gm)
    }

    @Test
    fun invalidReviewCannotWriteOrReachTheNarrator() {
        arrange()
        val before = saved()
        val malformed = listOf(
            "{}",
            assessment + "{}",
            assessment.replace("REPORT", "YES"),
            assessment.dropLast(1) + ""","2":"SET"}""",
            assessment.replace("3", "4"),
            assessment.replace("3", "purpose"),
            assessment.replace("\"REPORT\"", "true"),
        )
        for (bad in malformed) {
            assessment = bad
            assertThrows(StorageFailure.Unavailable::class.java) { say(cue) }
            assertEquals(before, saved())
            assertTrue(requests.none { it.first == "GM" })
        }
    }
}
