package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Every fixture command closes and reopens the real SQLite store and constructs a new dispatcher. */
internal open class CampaignAskFixture : CampaignRuntimeFixture() {
    protected val calls = mutableListOf<Pair<StoryRole, JsonNode>>()
    protected var activity = ActivityOffer("NONE", "")
    protected var narration = Narration(NarrationKind.ASK, "Which part do you inspect?", "")
    protected var world = Setting("Copper orchard", "Mira", "Shelter", "Dawn", "A sealed gate", "A broken beacon")
    override val gm = StoryPort { role, input ->
        val context = trialJson.readTree(input)
        calls += role to context
        when (role) {
            StoryRole.ARCHITECT -> trialJson.writeValueAsString(world)
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(activity)
            StoryRole.GM -> trialJson.writeValueAsString(narration)
            else -> super.gm.propose(role, input)
        }
    }

    protected fun history(): List<CampaignEvent> {
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        return events
    }

    protected fun saved(): CampaignSessionV2 {
        var result: CampaignSessionV2? = null
        useStore { result = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(result)
    }

    protected fun assertUnspent(before: Map<String, Any?>, after: Map<String, Any?>) {
        for (key in listOf("minute", "runtime", "recent", "sheet", "stats", "plan", "lastRoll", "activity")) {
            assertEquals(before[key], after[key], key)
        }
        assertTrue(faces.isEmpty())
    }

    protected fun context(role: StoryRole) = calls.last { it.first == role }.second
}

internal class CampaignAskContinuationTest : CampaignAskFixture() {
    @Test
    fun shortAnswerAfterContinueCarriesOriginalDeclarationAndQuestionToBothModels() {
        launch()
        val before = run()
        val original = HeroLine(who, MoveKind.FREE, null, "I inspect the sealed case without opening it.")
        activity = ActivityOffer("ASK", "Which side of the case?")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to original))
        val paused = send(CampaignVerb.CONTINUE)
        assertEquals(original, paused["pending"])
        assertEquals(paused, run())
        calls.clear()
        activity = ActivityOffer("NONE", "")
        narration = Narration(NarrationKind.SCENE, "A maker's stamp is visible.", "The stamp on the underside is now visible.")
        val command = cmd(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to original.copy(words = "The underside.")))
        val resolved = run(command)
        revision++
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.GM)) {
            val chain = context(role).path("clarification")
            assertEquals(trialJson.valueToTree<JsonNode>(original), chain.path("original"))
            assertEquals("Which side of the case?", chain.path("recent").single().at("/gm/reply").asText())
        }
        assertEquals("The underside.", context(StoryRole.ACTIVITY).path("current").asText())
        assertEquals("The underside.", context(StoryRole.GM).at("/current/words").asText())
        assertEquals(1, saved().base.story.history.size)
        assertNull(resolved["pending"])
        assertEquals(before["minute"], resolved["minute"])
        assertEquals(before["runtime"], resolved["runtime"])
        assertReplay(command, resolved)
    }

    @Test
    fun repeatedQuestionsKeepOriginalAndAcceptedAnswersWithoutSpending() {
        launch()
        val before = run()
        val first = say("Проверяю следы на водяном затворе.")
        val original = first["pending"]
        narration = Narration(NarrationKind.ASK, "Снаружи или внутри трубы?", "")
        val second = say("У нижнего края.")
        assertEquals(original, second["pending"])
        send(CampaignVerb.CONTINUE)
        calls.clear()
        narration = Narration(NarrationKind.ASK, "С какой стороны подходите?", "")
        val third = say("Снаружи.")
        assertEquals(original, third["pending"])
        val chain = context(StoryRole.GM).path("clarification").path("recent")
        assertEquals(listOf("Проверяю следы на водяном затворе.", "У нижнего края."), chain.map { it.at("/hero/words").asText() })
        assertEquals(listOf("Which part do you inspect?", "Снаружи или внутри трубы?"), chain.map { it.at("/gm/reply").asText() })
        assertUnspent(before, third)
        assertEquals(third, run())
        assertEquals(saved(), CampaignChronicle.restore(history()))
    }

    @Test
    fun anInformationQuestionDoesNotEndTheUnresolvedAskAfterReload() {
        launch()
        val before = run()
        val original = say("I inspect the sealed case without opening it.")["pending"]
        val ask = narration
        narration = Narration(NarrationKind.ANSWER, "PRIVATE-INTERRUPTING-ANSWER", "")
        val question = HeroLine(who, MoveKind.QUESTION, null, "PRIVATE-INTERRUPTING-QUESTION")
        val interrupted = send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to question))
        assertEquals(original, interrupted["pending"])
        assertEquals(narration, interrupted["answer"])
        assertUnspent(before, interrupted)
        send(CampaignVerb.CONTINUE)
        assertEquals(saved(), CampaignChronicle.restore(history()))
        calls.clear()
        narration = Narration(NarrationKind.SCENE, "A maker's stamp is visible.", "The underside bears a stamp.")
        val resolved = say("The underside.")
        for (role in listOf(StoryRole.ACTIVITY, StoryRole.GM)) {
            val chain = context(role).path("clarification")
            assertEquals(trialJson.valueToTree<JsonNode>(original), chain.path("original"))
            assertEquals(trialJson.valueToTree<JsonNode>(ask), chain.path("recent").single().path("gm"))
            assertFalse("PRIVATE-INTERRUPTING" in chain.toString())
        }
        assertNull(resolved["pending"])
        assertEquals(before["minute"], resolved["minute"])
        assertEquals(before["runtime"], resolved["runtime"])
        calls.clear()
        say("I now look at the roof.")
        assertFalse(context(StoryRole.ACTIVITY).has("clarification"))
        assertFalse(context(StoryRole.GM).has("clarification"))
    }

    @Test
    fun aPendingRuleWithoutAnAskDoesNotInventClarification() {
        launch()
        narration = Narration(NarrationKind.RULE, "The proposed check needs clarification.", "")
        val pending = say("I inspect the gate.")
        assertNull(pending["plan"])
        calls.clear()
        narration = Narration(NarrationKind.SCENE, "The hinges are intact.", "The hinges were inspected.")
        assertNull(say("I inspect its hinges.")["pending"])
        assertFalse(context(StoryRole.ACTIVITY).has("clarification"))
        assertFalse(context(StoryRole.GM).has("clarification"))
    }

    private fun assertReplay(command: CampaignCommand, resolved: Map<String, Any?>) {
        val eventCount = history().size
        calls.clear()
        assertEquals(resolved, run(command))
        assertEquals(resolved, run())
        assertTrue(calls.isEmpty())
        assertEquals(eventCount, history().size)
        assertThrows(StorageFailure.Conflict::class.java) { run(command.copy(operation = "f".repeat(32))) }
        assertEquals(resolved, run())
    }
}

internal class CampaignAskIsolationTest : CampaignAskFixture() {
    @Test
    fun cancelEndsTheThreadAndHandoffCannotExposeItsWords() {
        world = Setting("Медная гавань", "Ася", "Переправа", "Утро", "Ржавый маяк", "Тихая верфь")
        launch()
        val before = run()
        narration = Narration(NarrationKind.ANSWER, "PRIVATE-ANSWER", "")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "PRIVATE-QUESTION")))
        narration = Narration(NarrationKind.ASK, "Which part do you inspect?", "")
        say("PRIVATE-ASK declaration")
        say("PRIVATE-ASK short answer")
        narration = Narration(NarrationKind.ANSWER, "PRIVATE-ANSWER", "")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "PRIVATE-QUESTION")))
        val cancelled = send(CampaignVerb.CANCEL)
        assertNull(cancelled["pending"])
        assertNull(cancelled["answer"])
        assertUnspent(before, cancelled)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.CONTINUE)
        calls.clear()
        narration = Narration(NarrationKind.ASK, "Which weather vane?", "")
        say("I look at the weather vane.")
        assertFalse(context(StoryRole.GM).has("clarification"))
        narration = Narration(NarrationKind.SCENE, "The wind rises.", "The weather vane turns.")
        say("The copper one.")
        assertFalse(
            calls.any {
                "PRIVATE-ASK" in it.second.toString() ||
                    "PRIVATE-QUESTION" in it.second.toString() ||
                    "PRIVATE-ANSWER" in it.second.toString()
            },
        )
        assertEquals("p2", context(StoryRole.GM).at("/clarification/original/seat").asText())
    }

    @Test
    fun aChangedIntentionStaysCurrentAndDoesNotExecuteTheOldProposal() {
        launch()
        val before = run()
        activity = ActivityOffer("ASK", "Do you want to rest or inspect the balcony?")
        say("I need a pause.")
        send(CampaignVerb.CONTINUE)
        calls.clear()
        activity = ActivityOffer("NONE", "")
        narration = Narration(NarrationKind.SCENE, "The bell has a hairline crack.", "A crack on the bell is visible.")
        val after = say("No rest. I inspect the bell instead.")
        assertEquals("No rest. I inspect the bell instead.", context(StoryRole.ACTIVITY).path("current").asText())
        assertEquals("No rest. I inspect the bell instead.", context(StoryRole.GM).at("/current/words").asText())
        assertNull(after["activity"])
        assertNull(after["pending"])
        assertEquals(before["minute"], after["minute"])
        assertEquals(before["runtime"], after["runtime"])
    }

    @Test
    fun longClarificationThreadKeepsItsOriginAndOnlySixRecentExchanges() {
        launch()
        val before = run()
        say("The original declaration.")
        repeat(9) { index ->
            narration = Narration(NarrationKind.ASK, "Question $index?", "")
            say("Answer $index.")
            send(CampaignVerb.CONTINUE)
        }
        calls.clear()
        say("Another brief answer.")
        val chain = context(StoryRole.GM).path("clarification")
        assertEquals("The original declaration.", chain.at("/original/words").asText())
        assertEquals(6, chain.path("recent").size())
        assertEquals("Answer 3.", chain.path("recent").first().at("/hero/words").asText())
        assertEquals("Question 8?", chain.path("recent").last().at("/gm/reply").asText())
        assertUnspent(before, run())
    }
}

/** Reopens the real store between replies while the story adapter supplies controlled classifier decisions. */
internal class CampaignActivityAskRepeatTest : CampaignAskFixture() {
    @Test
    fun repeatedActivityQuestionYieldsToGmWithOriginalAndCurrentReply() {
        launch()
        val before = run()
        val question = "Which surface do you inspect?"
        activity = ActivityOffer("ASK", question)
        val original = say("I inspect the sealed container without opening it.")["pending"]
        assertTrue(calls.none { it.first == StoryRole.GM })
        calls.clear()
        narration = Narration(NarrationKind.SCENE, "A scratch is visible on its underside.", "The underside bears a scratch.")
        val resolved = say("The underside, still without opening it.")
        assertEquals(1, calls.count { it.first == StoryRole.ACTIVITY })
        assertEquals(1, calls.count { it.first == StoryRole.GM })
        val gm = context(StoryRole.GM)
        assertEquals(trialJson.valueToTree<JsonNode>(original), gm.at("/clarification/original"))
        assertEquals(question, gm.at("/clarification/recent/0/gm/reply").asText())
        assertEquals("The underside, still without opening it.", gm.at("/current/words").asText())
        assertEquals(narration, resolved["answer"])
        assertNull(resolved["pending"])
        assertNull(resolved["activity"])
        assertNull(resolved["plan"])
        assertEquals(before["runtime"], resolved["runtime"])
        assertEquals(before["minute"], resolved["minute"])
        assertTrue(faces.isEmpty())
        assertEquals(resolved, run())
        assertEquals(saved(), CampaignChronicle.restore(history()))
    }

    @Test
    fun freshActivityQuestionRemainsPendingWithoutCallingGm() {
        launch()
        val before = run()
        activity = ActivityOffer("ASK", "Which surface do you inspect?")
        val original = say("I inspect the container.")["pending"]
        calls.clear()
        activity = ActivityOffer("ASK", "With which instrument?")
        val asked = say("The underside.")
        assertEquals(original, asked["pending"])
        assertEquals(Narration(NarrationKind.ASK, "With which instrument?", ""), asked["answer"])
        assertTrue(calls.none { it.first == StoryRole.GM })
        assertUnspent(before, asked)
        assertEquals(asked, run())
    }

    @Test
    fun gmMayAskAgainAfterARepeatedActivityQuestionWithoutExecutingAnything() {
        launch()
        val before = run()
        val question = "Which surface do you inspect?"
        activity = ActivityOffer("ASK", question)
        val original = say("I inspect the container.")["pending"]
        calls.clear()
        narration = Narration(NarrationKind.ASK, "Which mark on the underside?", "")
        val asked = say("The underside.")
        assertEquals(1, calls.count { it.first == StoryRole.GM })
        assertEquals(narration, asked["answer"])
        assertEquals(original, asked["pending"])
        assertUnspent(before, asked)
        calls.clear()
        activity = ActivityOffer("NONE", "")
        narration = Narration(NarrationKind.ASK, "Which mark on the underside?", "")
        val repeatedGm = say("The narrow one.")
        assertEquals(narration, repeatedGm["answer"])
        assertEquals(original, repeatedGm["pending"])
        assertEquals(1, calls.count { it.first == StoryRole.GM })
        assertUnspent(before, repeatedGm)
        assertEquals(saved(), CampaignChronicle.restore(history()))
    }
}
