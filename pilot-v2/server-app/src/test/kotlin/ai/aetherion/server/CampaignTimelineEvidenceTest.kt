package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignTimelineGrowthTest : CampaignPartyFixture() {
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ADVANCEMENT -> """{"event":1}"""
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Смотритель услышал.", "Порт открыт."))
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun onlyAnAwardChangesTheLevelAndFollowDoesNotCompleteAQuest() {
        assemble(1)
        val line = HeroLine(who, MoveKind.FOLLOW, ThreadName.CENTRAL, "Следую по собственному решению.")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        say("Открываю порт.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        useStore { storage ->
            val report = trialJson.valueToTree<JsonNode>(campaignTimeline(storage.history(base, -1, revision), revision))
            val frames = report.required("frames")
            val gains = frames.flatMap { it.at("/evidence/levelChanges").toList() }
            assertEquals(1, gains.size)
            assertEquals(1, gains.single().required("levelBefore").intValue())
            assertEquals(2, gains.single().required("levelAfter").intValue())
            val decisions = frames.flatMap { it.required("publicEvents").toList() }
                .map { it.path("threadDecision") }.filter { !it.isNull }
            assertEquals("FOLLOW", decisions.single().required("decision").textValue())
            assertEquals("UNKNOWN", report.at("/limitations/questCompletionTyping").textValue())
        }
    }
}

internal class CampaignTimelineEncounterTest : CampaignRuntimeFixture() {
    @Test
    fun aProvedNpcDownKeepsUnknownDeathAndBossTyping() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.NPC_STEP)
        faces.add(17)
        send(CampaignVerb.REACT, mapOf("accept" to true))
        useStore { storage ->
            val report = trialJson.valueToTree<JsonNode>(campaignTimeline(storage.history(base, -1, revision), revision))
            val outcome = report.required("frames").flatMap { it.at("/evidence/encounters").toList() }.last()
            assertEquals("NPC_DOWN", outcome.required("outcomeAfter").textValue())
            assertTrue(outcome.required("boss").isNull)
            assertTrue(outcome.required("death").isNull)
        }
    }
}

internal class CampaignTimelineWorkTest : CommissionFixture() {
    @Test
    fun onlyTheSettledWorkReceiptProvesADoneJobAndPrivateAccountsStayUnprinted() {
        fundedSolo()
        hire()
        send(CampaignVerb.CONFIRM, propose())
        useStore { storage ->
            val running = trialJson.valueToTree<JsonNode>(campaignTimeline(storage.history(base, -1, revision), revision))
            assertTrue(running.required("frames").all { it.at("/evidence/jobs").isEmpty })
        }
        waitAnHour()
        topic = "NEWS_OPENING"
        ask("Дина, что изменилось за три дня?")
        useStore { storage ->
            val report = trialJson.valueToTree<JsonNode>(campaignTimeline(storage.history(base, -1, revision), revision))
            val jobs = report.required("frames").flatMap { it.at("/evidence/jobs").toList() }
            assertEquals("DONE", jobs.single().required("status").textValue())
            assertTrue(jobs.single().required("questCompleted").isNull)
            assertTrue(!report.toString().contains(secret))
            assertTrue(!report.toString().contains("Дина, что изменилось за три дня?"))
        }
    }
}
