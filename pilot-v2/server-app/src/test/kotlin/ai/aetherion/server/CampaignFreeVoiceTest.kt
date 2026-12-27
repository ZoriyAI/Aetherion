package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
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
        assertFalse(second.has("group") || second.has("recent") || contexts.last().contains("Я ухожу"))
        val result = saved()
        assertEquals(fixed, result.base.story.history.single().gm)
        assertEquals(listOf(0), result.growth?.pending)
    }

    @Test
    fun anotherInventedLineLeavesNoCommittedMoveAndResidentDialogueCanStillResume() {
        assemble(1)
        val before = saved()
        val person = before.base.story.group.heroes.first().character
        repeat(2) { replies += Narration(NarrationKind.SCENE, "Житель молчит.", "$person: «Плачу за всех».") }
        assertThrows(StorageFailure.Unavailable::class.java) { say("Показываю вывеску.") }
        assertEquals(before, saved())
        assertEquals(2, contexts.size)
        val npc = Narration(NarrationKind.SCENE, "Дина говорит: «$person, посмотри сюда».", "Огонь угас.")
        replies += npc
        assertEquals(npc, say("Показываю вывеску.")["answer"])
        assertEquals(3, contexts.size)
    }
}
