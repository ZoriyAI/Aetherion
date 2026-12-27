package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignSceneFocusTest : CampaignPartyFixture() {
    private val proposed = ArrayDeque<Any>()
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> trialJson.writeValueAsString(proposed.removeFirst())
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun emptySceneConsequenceGetsOneCorrectionBeforeTheOnlyCommit() {
        assemble(2)
        val response = Narration(NarrationKind.SCENE, "Здесь можно переночевать.", "Мастер указывает на сухую комнату.")
        proposed += SceneOffer("SCENE", "Согласен.", "")
        proposed += response
        val before = saved().base.story.history
        assertEquals(response, say("Предлагаю вместе устроить ночлег.")["answer"])
        val after = saved().base.story.history
        assertEquals(before, after.dropLast(1))
        assertEquals(response, after.last().gm)
        assertEquals(0, proposed.size)
    }

    @Test
    fun twoBlankConsequencesMustLeaveTheSameTurnWithoutTryingAThirdTime() {
        assemble(2)
        val state = saved()
        proposed += SceneOffer("SCENE", "I agree.", " ")
        proposed += SceneOffer("SCENE", "I agree.", "")
        assertThrows(StorageFailure.Unavailable::class.java) { say("I offer to help arrange shelter.") }
        assertEquals(state, saved())
        assertEquals(0, proposed.size)
    }

    @Test
    fun copiedFirstPersonProposalCannotTurnAnOldConsequenceIntoNewHistory() {
        assemble(2)
        val before = Narration(NarrationKind.SCENE, "Сторож зажигает фонарь.", "Свет ложится на доски у колодца.")
        proposed += before
        say("Оглядываюсь.")
        val state = saved()
        proposed += Narration(NarrationKind.SCENE, "Житель ждёт.", "${state.base.story.group.heroes.first().character} решает уйти.")
        proposed += Narration(NarrationKind.SCENE, "Я предлагаю вместе починить старую крышу.", before.development)
        assertThrows(StorageFailure.Unavailable::class.java) {
            say("Я обращаюсь к плотнику и предлагаю вместе починить старую крышу.")
        }
        assertEquals(state, saved())
        val answer = Narration(NarrationKind.SCENE, "Я смогу помочь только завтра.", "Плотник показывает трещину в балке.")
        proposed += answer
        assertEquals(answer, say("Я предлагаю вместе починить старую крышу.")["answer"])
    }

    @Test
    fun aBiographyDoesNotFitInAnyGeneratedName() {
        val story = "Мастер с пристани (не герой), который уже ушёл и теперь ждёт за поворотом и следит за мостом."
        val proposal = mapOf(
            "place" to "Рынок", "person" to "Тева", "need" to "Доставка",
            "opening" to "Открыты ворота", "central" to "Дойти до моста", "side" to "Купить хлеб",
            "secondPerson" to "Лио", "secondNeed" to "Отдых", "thirdPerson" to "Юри", "thirdNeed" to "Найти сумку",
        )
        for (field in listOf("person", "secondPerson", "thirdPerson")) {
            val raw = trialJson.writeValueAsString(proposal + (field to story))
            assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, raw) }
        }
    }
}
