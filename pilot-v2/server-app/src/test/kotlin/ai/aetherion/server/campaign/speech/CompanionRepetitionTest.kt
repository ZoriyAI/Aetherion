package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Only a new directed move rejects a complete copy of the last visible GM scene. */
internal class CompanionRepetitionTest : CompanionSpeechFixture() {
    private val previous = Narration(NarrationKind.SCENE, "На песке лежит тень от борта.", "Ветер шевелит край ткани.")
    private val replies = ArrayDeque<Narration>()
    private val requests = mutableListOf<String>()
    private val words = "Герой 2, подождёшь? Я осматриваю шов."
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM) {
            requests += context
            trialJson.writeValueAsString(replies.removeFirst())
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun start() {
        assemble(2)
        replies += previous
        say("Осматриваю песок.")
        requests.clear()
    }

    @Test
    fun aNewDirectedMoveGetsOneRepairInsteadOfThePreviousSpeakersResponse() {
        start()
        replies += previous
        val fixed = Narration(NarrationKind.SCENE, "На шве виден узел.", "Соль осыпается с ткани.")
        replies += fixed
        assertEquals(fixed, say(words)["answer"])
        assertEquals(2, requests.size)
        val repair = trialJson.readTree(requests.last())
        assertEquals("REPEATED_EXCHANGE", repair.path("narrationIssue").asText())
        assertEquals("p2", repair.path("companionRecipient").asText())
        assertEquals(words, repair.at("/current/words").asText())
        assertEquals(fixed, saved().base.story.history.last().gm)
    }

    @Test
    fun anotherCompleteCopyEndsSafelyWithoutAnExchangeOrRepeatedQuestion() {
        start()
        val before = saved()
        repeat(2) { replies += previous }
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, words)))
        val view = run(command)
        revision++
        assertEquals(view, run(command))
        assertEquals(2, requests.size)
        val after = saved()
        assertEquals(before.base.story.history, after.base.story.history)
        assertEquals(before.actors, after.actors)
        assertEquals(before.growth, after.growth)
        assertEquals(before.minute, after.minute)
        assertNull(after.base.pending)
        assertNull(after.base.plan)
        assertEquals(NarrationKind.ANSWER, after.base.answer?.kind)
        assertFalse(view.containsKey("addressedBy"))
        send(CampaignVerb.CONTINUE)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
    }

    @Test
    fun ordinaryObservationAndTheSameDirectedQuestionMayHaveTheSameVisibleAnswer() {
        start()
        replies += previous
        assertEquals(previous, say("Осматриваю песок ещё раз.")["answer"])
        assertEquals(1, requests.size)
        val line = HeroLine("p1", MoveKind.FREE, null, words)
        val old = Exchange(line, previous)
        val context = trialJson.writeValueAsString(mapOf("current" to line, "companionRecipient" to "p2", "recent" to listOf(old)))
        val raw = trialJson.writeValueAsString(previous)
        assertEquals(previous, CampaignFreeVoice.checked(line, context, group, raw, gm, context))
        assertEquals(1, requests.size)
    }

    @Test
    fun aLaterSentenceCanExplicitlyAddressOneCompanionWithoutChangingTheSpeaker() {
        val line = HeroLine("p1", MoveKind.FREE, null, "Посмотри на три кольца — среднее я назвала. Герой 2, угадай, какое я выбрала.")
        assertEquals("p2", CompanionSpeech.addressedHero(group, line)?.seat)
        assertEquals("p2", CompanionSpeech.actionRecipient(group, line, clarification = false)?.seat)
        assertNull(CompanionSpeech.addressedHero(group, line.copy(words = "Вспоминаю слова. Герой 2 is waiting.")))
        assertNull(CompanionSpeech.addressedHero(group, line.copy(words = "Вспоминаю слова. Герой 20, подожди.")))
        assertTrue(line.words.startsWith("Посмотри"))
    }
}
