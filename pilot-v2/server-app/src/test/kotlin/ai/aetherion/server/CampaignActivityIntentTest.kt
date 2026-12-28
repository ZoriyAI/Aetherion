package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignActivityIntentTest : CampaignRuntimeFixture() {
    private val calls = mutableListOf<Pair<StoryRole, JsonNode>>()
    private var choice = "NONE"
    private var clarification = ""
    private var narratorKind = NarrationKind.SCENE
    private var illegalNarratorKind: String? = null
    override val gm = StoryPort { role, context ->
        val tree = trialJson.readTree(context)
        calls += role to tree
        when (role) {
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer(choice, clarification))
            StoryRole.GM -> trialJson.writeValueAsString(
                SceneOffer(
                    illegalNarratorKind ?: narratorKind.name,
                    "Дина обдумывает ответ.",
                    if (narratorKind ==
                        NarrationKind.SCENE
                    ) {
                        "Дина запомнила слова."
                    } else {
                        ""
                    },
                ),
            )
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun classifierSeesOnlyCurrentWordsPersonAndAvailabilityAfterPreviousRest() {
        launch()
        choice = "SHORT"
        say("Передохну")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_FINISH)
        val before = run()
        choice = "NONE"
        calls.clear()
        val after = say("Хочу предложить собственное дело")
        assertEquals(listOf(StoryRole.ACTIVITY, StoryRole.GM), calls.map { it.first })
        val request = calls.first().second
        assertEquals(setOf("current", "person", "activities", "serviceTopics"), request.fieldNames().asSequence().toSet())
        assertEquals("""{"HIRE_OPENING":"Дина"}""", request.path("serviceTopics").toString())
        assertEquals("Хочу предложить собственное дело", request.path("current").asText())
        assertEquals("Дина", request.path("person").asText())
        assertFalse(calls.last().second.has("activities"))
        assertEquals(before["minute"], after["minute"])
        assertEquals(before["runtime"], after["runtime"])
        assertNull(after["activity"])
    }

    @Test
    fun clarificationCreatesOnlyPendingWordsAndSafeAnswerWithoutNarratorOrSpending() {
        launch()
        val before = run()
        choice = "ASK"
        clarification = "Отдохнуть час или поговорить?"
        calls.clear()
        val request = cmd(
            CampaignVerb.SPEAK,
            mapOf(
                "confirmed" to true,
                "line" to HeroLine(who, MoveKind.FREE, null, "Пора сделать перерыв?"),
            ),
        )
        val after = run(request)
        assertEquals(listOf(StoryRole.ACTIVITY), calls.map { it.first })
        assertEquals(Narration(NarrationKind.ASK, clarification, ""), after["answer"])
        assertEquals("Пора сделать перерыв?", (after["pending"] as HeroLine).words)
        assertNull(after["activity"])
        assertNull(after["plan"])
        assertEquals(before["minute"], after["minute"])
        assertEquals(before["runtime"], after["runtime"])
        assertEquals(before["recent"], after["recent"])
        assertEquals(after, run(request))
        assertEquals(1, calls.size)
    }

    @Test
    fun questionsAndQuestDecisionsNeverReachActivityClassifier() {
        launch()
        choice = "LONG"
        for ((kind, thread) in listOf(
            MoveKind.QUESTION to null,
            MoveKind.FOLLOW to ThreadName.CENTRAL,
            MoveKind.DECLINE to ThreadName.SIDE,
        )) {
            calls.clear()
            narratorKind = if (kind == MoveKind.QUESTION) NarrationKind.ANSWER else NarrationKind.SCENE
            val after = send(
                CampaignVerb.SPEAK,
                mapOf(
                    "confirmed" to (kind != MoveKind.QUESTION),
                    "line" to HeroLine(who, kind, thread, "Расскажи про ночлег"),
                ),
            )
            assertEquals(listOf(StoryRole.GM), calls.map { it.first })
            assertNull(after["activity"])
            assertEquals(0L, after["minute"])
        }
    }

    @Test
    fun unavailableLongRestCannotBeProposedAgainAndRejectedChoicePreservesSave() {
        launch()
        choice = "LONG"
        say("Сплю")
        send(CampaignVerb.CONFIRM)
        val before = completeLongRest()
        calls.clear()
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { say("Хочу ещё спать") }
        assertTrue("LONG" !in calls.single().second.path("activities").map { it.asText() })
        assertEquals(before, run())
    }

    @Test
    fun narratorCannotSmuggleAnActivityAfterClassifierReturnsNone() {
        launch()
        val before = run()
        illegalNarratorKind = "SHORT"
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { say("Продолжаю разговор") }
        assertEquals(before, run())
    }
}
