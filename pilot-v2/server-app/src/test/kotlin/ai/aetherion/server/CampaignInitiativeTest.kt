package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignInitiativeTest : LocalRoadFixture() {
    @Test
    fun aChangeOfMindInOrdinarySpeechSupersedesTheFormerGoal() {
        val draft = campaignDraft(group, gm)
        for (words in listOf("Больше не хочу искать сад. Теперь буду строить лодку.", "I no longer want to look for a garden.")) {
            val entries = listOf("Я хочу найти сад", words).map {
                Exchange(HeroLine("p1", MoveKind.FREE, null, it), Narration(NarrationKind.SCENE, "Слышу.", "Принято."))
            }
            val story = draft.base.story.copy(history = entries)
            val state = draft.copy(base = draft.base.copy(phase = CampaignPhase.PLAY, story = story))
            val prompt = createPrompt(state, HeroLine("p1", MoveKind.FREE, null, "Осматриваюсь."))
            assertEquals(words, prompt.at("/playerIntentions/0/words").asText())
        }
    }

    @Test
    fun onlyAnExplicitQuestionCanRecallTheSpeakersDeclinedOfferAsPastEvidence() {
        val draft = campaignDraft(group, gm)
        val line = HeroLine("p1", MoveKind.DECLINE, ThreadName.CENTRAL, "Остаюсь здесь")
        val refused = Exchange(line, Narration(NarrationKind.SCENE, "Слышу.", "Принято."))
        val world = draft.base.story.world.copy(central = "Осмотреть улицу", side = "Искать ключи")
        val story = draft.base.story.copy(world = world, history = listOf(refused))
        val game = draft.copy(base = draft.base.copy(phase = CampaignPhase.PLAY, story = story))
        val query = HeroLine("p1", MoveKind.QUESTION, null, "Где мы остановились? От чего я отказалась?")
        for (text in listOf(query.words, "Что я отклонил?", "What did I turn down?", "Which offer did I decline?")) {
            val prompt = createPrompt(game, query.copy(words = text))
            assertEquals(world.central, prompt.at("/declinedHistory/CENTRAL").asText(), text)
            assertEquals(1, prompt.path("declinedHistory").size())
            assertFalse(prompt.path("world").has("central"))
        }
        assertFalse(createPrompt(game, query.copy(kind = MoveKind.FREE)).has("declinedHistory"))
        assertFalse(createPrompt(game, query.copy(seat = "p2")).has("declinedHistory"))
        assertFalse(createPrompt(game, query.copy(words = "Какая погода?")).has("declinedHistory"))
        val accepted = refused.copy(hero = line.copy(kind = MoveKind.FOLLOW, words = "Передумала, беру дело"))
        val changed = game.copy(base = game.base.copy(story = story.copy(history = story.history + accepted)))
        assertFalse(createPrompt(changed, query).has("declinedHistory"))
    }

    @Test
    fun helpAfterRestartDoesNotBecomeEitherAPublicDisclosureOrAPartyWideDenial() {
        begin()
        send(CampaignVerb.SHEET, cash())
        intent = "AID_OPENING"
        renderAid()
        vote()
        send(CampaignVerb.CONTINUE)
        val query = "Кто помог жителю, что сделано и какие из двух дел мы приняли?"
        val recorded = messages.size
        assertTrue("свёрток" in ask(query))
        assertEquals(recorded, messages.size)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        val answer = ask(query)
        assertTrue("личном журнале" in answer && "других героев" in answer)
        assertTrue("без решения 2" in answer)
        assertFalse("свёрток" in answer || "Дина" in answer || "Никто" in answer)
        assertEquals(recorded, messages.size)
        val state = saved()
        val prompt = trialJson.createObjectNode()
        CampaignInitiative.include(state, HeroLine("p2", MoveKind.FREE, null, "Смотрю на реку"), prompt)
        assertFalse(prompt.has("playerIntentions"))
    }

    @Test
    fun playerWordsSurviveRefusalsUnrelatedTurnsAndReopenWhilePersonalLogsStayHidden() {
        val draft = campaignDraft(group, gm)
        fun turn(seat: String, words: String, kind: MoveKind = MoveKind.FREE, thread: ThreadName? = null) =
            Exchange(HeroLine(seat, kind, thread, words), Narration(NarrationKind.SCENE, "Слышу.", "Принято."))

        val history = group.heroes.flatMap { hero ->
            ThreadName.entries.map { turn(hero.seat, "Отклоняю старое поручение", MoveKind.DECLINE, it) }
        } + listOf(
            turn("p1", "Я хочу найти старый сад"),
            turn("p2", "Моя цель — построить причал"),
            turn("p1", "Меняю цель. Я намерен искать озеро"),
        ) + List(13) { turn("p2", "Обсуждаю погоду $it") }
        val story = draft.base.story.copy(history = history)
        val state = draft.copy(base = draft.base.copy(phase = CampaignPhase.PLAY, story = story))
        val reopened = CampaignDelta.decodeCurrent(trialJson.writeValueAsString(state))
        val line = HeroLine("p1", MoveKind.FREE, null, "Продолжу своё дело")
        val data = createPrompt(reopened, line)
        assertEquals(2, data.path("playerIntentions").size())
        assertTrue("озеро" in data["playerIntentions"].toString() && "причал" in data["playerIntentions"].toString())
        assertFalse("старый сад" in data["playerIntentions"].toString())
        assertTrue(data["declinedBySpeaker"].size() == 2)
        assertFalse("старое поручение" in data.toString())
        assertFalse(data["world"].has("need") || data["world"].has("opening"))
        assertTrue(data["people"].all { it.has("person") && !it.has("need") })
        val choice = HeroLine("p1", MoveKind.FOLLOW, ThreadName.CENTRAL, "Беру первое дело")
        val follow = Exchange(choice, Narration(NarrationKind.SCENE, "Слышу.", "Принято."))
        verifyChange(state, follow, line)
    }

    private fun verifyChange(state: CampaignSessionV2, follow: Exchange, line: HeroLine) {
        val story = state.base.story
        val history = story.history
        val next = state.copy(base = state.base.copy(story = story.copy(history = history + follow)))
        assertEquals(listOf("SIDE"), createPrompt(next, line)["declinedBySpeaker"].map { it.textValue() })
        val other = createPrompt(next, line.copy(seat = "p2"))
        assertEquals(2, other["declinedBySpeaker"].size())
        assertTrue("Беру первое дело" in other["recent"].toString())
        assertTrue("Отклоняю старое поручение" in other.at("/continuity/evidence").toString())
    }

    private fun createPrompt(game: CampaignSessionV2, line: HeroLine): JsonNode {
        val story = game.base.story
        val data = trialJson.readTree(story.context(line, story.history.take(2))) as ObjectNode
        data.set<JsonNode>("continuity", trialJson.valueToTree(CampaignContinuity.context(game, line)))
        game.includeResidents(data)
        CampaignInitiative.include(game, line, data)
        return data
    }
}
