package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class EmptyPrivateAnswerTest : LocalAccountsFixture() {
    private val question = "Мастер, вы когда-нибудь звали кого-нибудь вам помочь?"
    private val requests = mutableListOf<String>()
    private var first = SceneOffer("ANSWER", "", "")
    private var repair = SceneOffer("ANSWER", "Мастер качает головой.", "")
    override val gm = StoryPort { role, context ->
        if (role != StoryRole.GM) return@StoryPort super.gm.propose(role, context)
        val data = trialJson.readTree(context)
        val result = if (data.at("/current/kind").asText() == "FREE") {
            SceneOffer("SCENE", "Мастер прячет мел.", "Знак остаётся на воротах.")
        } else {
            requests += context
            if (data.path("answerOnly").asBoolean()) repair else first
        }
        trialJson.writeValueAsString(result)
    }

    private fun prepare() {
        fundedSolo()
        intent = "NONE"
        say("Договариваюсь о встрече.")
        say("Спрашиваю про знак.")
    }

    @Test
    fun oneAnswerOneReceiptNoNewAccount() {
        prepare()
        val before = saved()
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, question)))
        assertEquals(repair.reply, ask(question))
        val after = saved()
        assertEquals(before.placeHistory, after.placeHistory)
        assertEquals(before.base.story, after.base.story)
        assertEquals(after.base.answer, run(command)["answer"])
        assertEquals(after, saved())
        assertEquals(2, requests.size)
        val prompt = trialJson.readTree(requests.last())
        assertTrue(prompt.path("answerOnly").asBoolean())
        assertEquals(question, prompt.at("/current/words").asText())
        for (key in listOf("serviceTopics", "marketTopics", "memoryTopics", "newsTopics")) assertFalse(prompt.has(key))
        assertFalse(secret in requests.last())
    }

    @Test
    fun invalidRepairStopsWithoutSideEffects() {
        prepare()
        val before = saved()
        first = first.copy(reply = "   ")
        val invalid = listOf(first, first.copy(kind = "NEWS_OPENING"), first.copy(kind = "MY_AID"), repair.copy(development = "След."))
        for (candidate in invalid) {
            repair = candidate
            val count = requests.size
            assertThrows(StorageFailure.Unavailable::class.java) { ask(question) }
            assertEquals(count + 2, requests.size)
            assertEquals(before, saved())
        }
    }

    @Test
    fun invalidProseIsRecomposedWithoutTruncatingOrReplayingIt() {
        prepare()
        val before = saved()
        for (bad in listOf("Ж".repeat(677), "Рыбак\nмолчит", "Улов\u200Bскрыт", "Смотритель предложил: ", "Он сказал: «")) {
            first = first.copy(reply = bad)
            val count = requests.size
            assertEquals(repair.reply, ask(question))
            assertEquals(count + 2, requests.size)
            val prompt = trialJson.readTree(requests.last())
            assertTrue(prompt.path("answerOnly").asBoolean())
            assertFalse(bad in prompt.toString())
            assertFalse(secret in requests.last())
            assertEquals(before.base.story, saved().base.story)
        }
    }

    @Test
    fun twoOversizedAnswersHaveAClosedDiagnosticAndNoEffect() {
        prepare()
        val before = saved()
        first = repair.copy(reply = "Частная строка".repeat(60))
        repair = first
        val rows = mutableListOf<String>()
        val diagnostic = CampaignDiagnostic { rows += it }
        diagnostic.unavailable(assertThrows(StorageFailure.Unavailable::class.java) { ask(question) })
        assertEquals(listOf("CAMPAIGN_FAILURE reason=NARRATION_REPLY_LIMIT lastRole=NONE"), rows)
        assertEquals(2, requests.size)
        assertEquals(before, saved())
        assertEquals("REPLY_LIMIT", trialJson.readTree(requests.last()).path("narrationIssue").asText())
    }

    @Test
    fun maximumValidAnswerIsKeptVerbatim() {
        prepare()
        first = first.copy(reply = "Я".repeat(PUBLIC_LINE_LIMIT))
        assertEquals(first.reply, ask(question))
        assertEquals(1, requests.size)
    }

    @Test
    fun aValidDirectReplyNeedsNoSecondCall() {
        prepare()
        first = repair
        assertEquals(repair.reply, ask(question))
        assertEquals(1, requests.size)
    }
}
