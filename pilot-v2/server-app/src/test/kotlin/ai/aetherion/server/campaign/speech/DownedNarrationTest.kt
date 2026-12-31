package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A fabricated reply and a fabricated physical consequence must both be discarded before storage. */
internal class DownedNarrationTest : CampaignPartyFixture() {
    private val scene = """{"people":[{"person":"Драгомил","down":true},{"person":"Велимир","down":false}]}"""
    private val line = HeroLine("p1", MoveKind.FREE, null, "Проверяю, можно ли пройти.")
    private val valid = Narration(NarrationKind.SCENE, "Велимир отвечает: «Можно».", "Драгомил лежит у ворот.")

    @Test
    fun aBadAnswerOrConsequenceGetsOneFreshAttemptWithoutLeakingRejectedWords() {
        for (proposal in listOf(
            valid.copy(reply = "Драгомил: «Пропускаю всех»."),
            valid.copy(development = "Драгомил отходит от ворот и отпускает задвижку."),
            valid.copy(reply = "Драгомил прекращает сопротивление: «Проходите»."),
            valid.copy(reply = "Драгомил ответил: «Проходите»."),
            valid.copy(development = "Драгомил медленно уходит."),
            valid.copy(reply = "Поверженный Драгомил отвечает: «Нет»."),
        )) {
            var calls = 0
            val director = StoryPort { role, repair ->
                calls++
                assertEquals(StoryRole.GM, role)
                assertEquals("RESIDENT_DOWN", trialJson.readTree(repair)["narrationIssue"].textValue())
                assertFalse(repair.contains("задвижку"))
                trialJson.writeValueAsString(valid)
            }
            assertEquals(valid, resolve(proposal, director))
            assertEquals(1, calls)
        }
    }

    @Test
    fun aSecondImpossibleDraftBecomesANoticeWithoutAWorldChange() {
        val bad = valid.copy(development = "Драгомил уходит в лес.")
        var calls = 0
        val director = StoryPort { _, _ ->
            calls++
            trialJson.writeValueAsString(bad)
        }
        val answer = resolve(bad, director)
        assertEquals(1, calls)
        assertEquals(NarrationKind.ANSWER, answer.kind)
        assertEquals("", answer.development)
        assertFalse(answer.reply.contains("лес"))
    }

    @Test
    fun aBystanderCanTalkAboutTheFallenAndRecallEarlierWords() {
        for (reply in listOf(
            "Велимир говорит: «Драгомил не отвечает».",
            "Драгомил не встаёт.",
            "Раньше Драгомил говорил о проходе.",
            "Драгомил лежит на земле. Велимир отходит.",
            "Если Драгомил встанет, его заметят.",
            "Драгомил повержен.",
        )) {
            val proposal = valid.copy(reply = reply)
            assertEquals(proposal, resolve(proposal, StoryPort { _, _ -> error("unexpected repair") }))
        }
    }

    @Test
    fun aPrivateQuestionCannotTurnAResidentIntoASpeaker() {
        val context = """{"people":[{"person":"Tom","down":true}]}"""
        var calls = 0
        val director = StoryPort { _, _ ->
            calls++
            val reply = if (calls == 1) "Tom says: “I can walk.”" else "Tom is still down."
            trialJson.writeValueAsString(SceneOffer("ANSWER", reply, ""))
        }
        val answer = WitnessInquiry(director, "Who is still here?").question(context)
        assertEquals(SceneOffer("ANSWER", "Tom is still down.", ""), answer)
        assertEquals(2, calls)
    }

    @Test
    fun aCheckCannotCommitAFalseOutcomeEvenIfTheOtherBranchIsPossible() {
        val down = DownedNarration(trialJson.readTree(scene))
        val possible = "Под навесом видны следы."
        val impossible = "Драгомил встаёт и протягивает ключ."
        for ((yes, no) in listOf(possible to impossible, impossible to possible)) {
            val raw = """{"skill":"PERCEPTION","ability":"WIS","dc":"13","onSuccess":"$yes","onFailure":"$no"}"""
            val reasons = mutableListOf<String>()
            val proposal = CampaignCheck.propose(StoryPort { _, _ -> raw }, scene, down) { _, reason -> reasons += reason }
            assertEquals(null, proposal)
            assertEquals(listOf("RESIDENT_DOWN_OUTCOME_UNRESOLVED"), reasons)
        }
    }

    @Test
    fun freshPastSpeechAndModifiedActionsAreRejectedInBothLanguages() {
        val down = DownedNarration(
            trialJson.readTree(
                """{"people":[{"person":"Драгомил","down":true},{"person":"Tom","down":true}]}""",
            ),
        )
        for (text in listOf(
            "Драгомил ответил: «Можно».",
            "Драгомил медленно уходит.",
            "Поверженный Драгомил отвечает.",
            "Tom quietly walked away.",
            "Fallen Tom replied: “Yes.”",
            "Велимир молчит. Драгомил ответил: «Можно».",
            "“Tom walked away.” Tom says: “I am here.”",
        )) {
            assertTrue(down.contradicts(text), text)
        }
    }

    @Test
    fun quotationsMemoriesAndNegatedActionsDoNotInventFreshActions() {
        val down = DownedNarration(
            trialJson.readTree(
                """{"people":[{"person":"Драгомил","down":true},{"person":"Tom","down":true}]}""",
            ),
        )
        for (text in listOf(
            "Велимир вспоминает: «Драгомил ответил: да. Драгомил уходит».",
            "«Драгомил ответил: да» — вспоминает Велимир.",
            "Раньше Драгомил ответил: «Можно».",
            "Велимир помнит, как Драгомил медленно уходит.",
            "Драгомил медленно не уходит.",
            "Поверженный Драгомил не отвечает.",
            "Tom quietly did not walk away.",
            "Earlier Tom quietly walked away.",
            "She remembers: “Tom replied: yes. Tom walked away.”",
            "\"Tom walked away.\" is an old quotation.",
            "If Tom walks away, we will notice.",
        )) {
            assertFalse(down.contradicts(text), text)
        }
    }

    private fun resolve(offer: Narration, director: StoryPort) =
        CampaignFreeVoice.checked(line, scene, group, trialJson.writeValueAsString(offer), director, scene)
}
