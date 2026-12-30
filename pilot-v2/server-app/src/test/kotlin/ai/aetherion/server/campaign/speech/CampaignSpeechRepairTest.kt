package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.io.IOException

internal class CampaignSpeechRepairTest : CampaignPartyFixture() {
    private val contexts = mutableListOf<String>()
    private val answers = ArrayDeque<String>()
    private val malformed = """{"reply":"Недопустимое содержимое","kind":5}"""
    private val words = "Приглядываюсь к воротам."
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> """{"kind":"NONE","reply":""}"""
            StoryRole.GM -> {
                contexts += context
                answers.removeFirstOrNull() ?: throw StorageFailure.Unavailable("Story unavailable", IOException())
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun malformedOfferGetsOnePrivateRepairAndOnlyOneCommittedExchange() {
        assemble(3, starter = "p3")
        answers.add(malformed)
        answers.add("""{"kind":"SCENE","reply":"Засов скрипит.","development":"В щели виден свет."}""")
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, words)))
        val answer = run(command)
        revision++
        assertEquals("Засов скрипит.", (answer["answer"] as Narration).reply)
        assertEquals(answer, run(command))
        assertEquals(2, contexts.size)
        assertEquals("INVALID_PROPOSAL", trialJson.readTree(contexts.last()).path("narrationIssue").asText())
        assertFalse(contexts.last().contains("Недопустимое содержимое"))
        assertEquals(words, saved().base.story.history.single().hero.words)
    }

    @Test
    fun twoInvalidAnswersCannotCreateAnExchangeOrAThirdRequest() {
        assemble()
        val before = saved()
        answers.add(malformed)
        answers.add("broken")
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(2, contexts.size)
        assertEquals(before, saved())
    }

    @Test
    fun aTransportFailureDoesNotRegenerateAnAbsentProposal() {
        assemble()
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(1, contexts.size)
        assertEquals(before, saved())
    }
}
