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

internal class CampaignFreeVoiceTest : CampaignPartyFixture() {
    private val replies = ArrayDeque<Narration>()
    private val contexts = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> {
                contexts += context
                trialJson.writeValueAsString(replies.removeFirst())
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun quietObservationDoesNotLeaveAnAnswerWaitingForAnImpossibleDecision() {
        assemble(2)
        replies += Narration(NarrationKind.ANSWER, "Вода звучит ровно.", "")
        val repair = Narration(NarrationKind.SCENE, "Вода звучит ровно.", "По чаше расходится рябь.")
        replies += repair
        assertEquals(repair, say("Просто слушаю плеск воды в фонтане.")["answer"])
        val state = saved().base
        assertEquals(null, state.pending)
        assertEquals(null, state.plan)
        assertEquals(repair, state.story.history.last().gm)
        assertEquals(2, contexts.size)
    }

    @Test
    fun inventedHeroQuoteIsReplacedOnceBeforeItCanEnterHistory() {
        assemble(2)
        val other = saved().base.story.group.heroes.last().character
        val words = "Предлагаю вместе открыть мастерскую для тех, кто остался без крова."
        replies += Narration(NarrationKind.SCENE, "$other останавливается, смотрит на стекло и говорит: «Я ухожу».", "Тихо.")
        val fixed = Narration(NarrationKind.SCENE, "Хозяйка открывает дверь.", "Под крышей есть место для двоих.")
        replies += fixed
        assertEquals(fixed, say(words)["answer"])
        assertEquals(2, contexts.size)
        val second = trialJson.readTree(contexts.last())
        assertTrue(second.path("worldResponseOnly").asBoolean())
        assertEquals(words, second.path("current").path("words").asText())
        assertFalse(second.has("group") || second.has("recent"))
        assertFalse(contexts.last().contains("Я ухожу"))
        val result = saved()
        assertEquals(fixed, result.base.story.history.single().gm)
        assertEquals(listOf(0), result.growth?.pending)
    }

    private fun companyForRepair(): Company = group.copy(
        heroes = draft(1).heroes.map { it.copy(basis = ClassBasis.FIGHTER, heritage = "Мореходы", originId = "origin-1") },
        worldTerms = WorldTerms(
            "RU",
            mapOf("classFIGHTER" to "Страж путей", "ARCANA" to "Тайное знание"),
            setting = WorldSetting(
                "Мир рек",
                "Эра лодок",
                listOf("Реки связывают города"),
                listOf("Мореходы"),
                listOf(
                    WorldOrigin(
                        "origin-1",
                        "Герой учился хранить речные записи.",
                        "Узнать знак мастера на лодке.",
                        CharacterSheetBackground.SAGE,
                    ),
                ),
            ),
        ),
    )

    @Test
    fun repairRetainsProjectedVocabularyAndPublicRepliesWithoutPrivateQuestion() {
        val company = companyForRepair()
        send(CampaignVerb.CREATE, company)
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, sheet)
        val public = Narration(NarrationKind.SCENE, "Дверь остаётся открытой.", "Под навесом убран последний ящик.")
        replies += public
        say("Я хочу сделать место доступным всем.")
        replies += Narration(NarrationKind.ANSWER, "ЛИЧНЫЙ ОТВЕТ", "")
        send(
            CampaignVerb.SPEAK,
            mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "ЛИЧНЫЙ ВОПРОС")),
        )
        val hero = company.heroes.single().character
        replies += Narration(NarrationKind.SCENE, "$hero говорит: «Я ухожу».", "Тихо.")
        val fixed = Narration(NarrationKind.SCENE, "Место пригодится соседям.", "Под навесом остаётся свободный проход.")
        replies += fixed
        assertEquals(fixed, say("Обсуждаю с хозяйкой другой способ обустроить место.")["answer"])
        val original = trialJson.readTree(contexts[contexts.lastIndex - 1])
        val repair = trialJson.readTree(contexts.last())
        assertTrue(repair.path("worldResponseOnly").asBoolean())
        assertEquals(original.path("group"), repair.path("group"))
        assertEquals("Страж путей", repair.at("/group/worldTerms/names/classFIGHTER").asText())
        assertFalse(repair.at("/group/worldTerms/names").has("ARCANA"))
        assertEquals("origin-1", repair.at("/group/heroes/0/originId").asText())
        assertEquals(trialJson.valueToTree<JsonNode>(company.worldTerms?.setting), repair.at("/group/worldTerms/setting"))
        assertEquals(original.path("recent"), repair.path("recent"))
        assertEquals(public.development, repair.at("/recent/0/gm/development").asText())
        assertEquals(original.path("playerIntentions"), repair.path("playerIntentions"))
        assertEquals("Я хочу сделать место доступным всем.", repair.at("/playerIntentions/0/words").asText())
        assertFalse(contexts.last().contains("ЛИЧНЫЙ ВОПРОС") || contexts.last().contains("ЛИЧНЫЙ ОТВЕТ"))
        assertFalse(contexts.last().contains("Я ухожу"))
        assertEquals(fixed, saved().base.story.history.last().gm)
    }

    @Test
    fun anotherInventedLineLeavesNoCommittedMoveAndResidentDialogueCanStillResume() {
        assemble(1)
        val before = saved()
        val person = before.base.story.group.heroes.first().character
        repeat(2) { replies += Narration(NarrationKind.SCENE, "Житель молчит.", "$person: «Плачу за всех».") }
        val failure = assertThrows(StorageFailure.Unavailable::class.java) { say("Показываю вывеску.") }
        val rows = mutableListOf<String>()
        CampaignDiagnostic { rows += it }.unavailable(failure)
        assertEquals(listOf("CAMPAIGN_FAILURE reason=NARRATION_HERO_ACTION lastRole=NONE"), rows)
        assertEquals(before, saved())
        assertEquals(2, contexts.size)
        val npc = Narration(NarrationKind.SCENE, "Дина говорит: «$person, посмотри сюда».", "Огонь угас.")
        replies += npc
        assertEquals(npc, say("Показываю вывеску.")["answer"])
        assertEquals(3, contexts.size)
    }
}
