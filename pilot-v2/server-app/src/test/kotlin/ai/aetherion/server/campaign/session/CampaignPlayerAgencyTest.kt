package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPlayerAgencyTest : CampaignPartyFixture() {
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
    fun russianActiveHeroActionInReplyNeedsWorldOnlyReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.first().character
        replaced(Narration(NarrationKind.SCENE, "$hero открывает дверь и входит в мастерскую.", "Тихо."))
    }

    @Test
    fun englishOtherHeroActionInReplyNeedsWorldOnlyReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        replaced(Narration(NarrationKind.SCENE, "$hero opens the door and enters the workshop.", "Quiet."))
    }

    @Test
    fun russianOtherHeroActionAfterNewSentenceInDevelopmentNeedsReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        replaced(Narration(NarrationKind.SCENE, "Житель кивает.", "Дверь скрипит. $hero берёт ключ и уходит."))
    }

    @Test
    fun englishActiveHeroActionAfterNpcResponseNeedsReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.first().character
        replaced(Narration(NarrationKind.SCENE, "The resident replies: “The door is open.” $hero enters.", "Quiet."))
    }

    @Test
    fun russianOtherHeroActionAfterNpcResponseNeedsReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        replaced(Narration(NarrationKind.SCENE, "Дина отвечает: «Ключ у двери». $hero забирает ключ.", "Тихо."))
    }

    @Test
    fun englishOtherHeroActionInDevelopmentNeedsReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        replaced(Narration(NarrationKind.SCENE, "The resident waits.", "$hero takes the key and leaves."))
    }

    @Test
    fun repeatedInventedActionsLeaveNoCommittedMoveAndSameRequestCanResume() {
        assemble(2)
        val before = saved()
        val hero = before.base.story.group.heroes.last().character
        replies += Narration(NarrationKind.SCENE, "$hero открывает дверь.", "Тихо.")
        replies += Narration(NarrationKind.SCENE, "The resident waits.", "$hero takes the key.")
        assertThrows(StorageFailure.Unavailable::class.java) { say("Показываю вывеску.") }
        assertEquals(before, saved())
        assertEquals(2, contexts.size)
        val legal = Narration(NarrationKind.SCENE, "Мастер зовёт $hero к окну.", "Дверь остаётся закрытой.")
        replies += legal
        assertEquals(legal, say("Показываю вывеску.")["answer"])
        assertEquals(3, contexts.size)
        assertEquals(listOf(legal), saved().base.story.history.map { it.gm })
    }

    @Test
    fun russianNpcCanAddressHeroWithoutChoosingTheirAction() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        accepted(Narration(NarrationKind.SCENE, "Мастер зовёт $hero к окну.", "Дина говорит: «$hero, посмотри сюда»."))
    }

    @Test
    fun englishNpcCanAddressHeroWithoutChoosingTheirAction() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        accepted(Narration(NarrationKind.SCENE, "The master calls $hero to the window.", "Dina says: “$hero, look here.”"))
    }

    @Test
    fun aNewActCannotBeHiddenInsideTheConsequenceOfAnObservation() {
        assemble(2)
        val hero = saved().base.story.group.heroes.first().character
        replaced(Narration(NarrationKind.SCENE, "Ткань цела.", "Пыль оседает, когда $hero снимает ремень."))
    }

    @Test
    fun aNewActByAnotherPlayerInsideAnEnglishTimeClauseNeedsReplacement() {
        assemble(2)
        val hero = saved().base.story.group.heroes.last().character
        replaced(Narration(NarrationKind.SCENE, "After $hero opens the gate, a bell rings.", "A guard turns."))
    }

    @Test
    fun aConditionOnAFutureChoiceIsStillAnOffer() {
        assemble(2)
        val hero = saved().base.story.group.heroes.first().character
        accepted(Narration(NarrationKind.SCENE, "Если $hero захочет, я покажу дорогу.", "Мастер ждёт ответа."))
    }

    private fun replaced(invalid: Narration) {
        val words = "Показываю вывеску."
        val legal = Narration(NarrationKind.SCENE, "Хозяйка открывает дверь.", "Под крышей есть место для двоих.")
        replies += invalid
        replies += legal
        assertEquals(legal, say(words)["answer"])
        assertEquals(2, contexts.size)
        val correction = trialJson.readTree(contexts.last())
        assertTrue(correction.path("worldResponseOnly").asBoolean())
        assertEquals(words, correction.path("current").path("words").asText())
        assertFalse(correction.has("group") || correction.has("recent"))
        assertEquals(listOf(legal), saved().base.story.history.map { it.gm })
    }

    private fun accepted(legal: Narration) {
        replies += legal
        assertEquals(legal, say("Показываю вывеску.")["answer"])
        assertEquals(1, contexts.size)
        assertEquals(listOf(legal), saved().base.story.history.map { it.gm })
    }
}
