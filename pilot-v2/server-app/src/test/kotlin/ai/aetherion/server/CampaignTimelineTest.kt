package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignTimelineTest : CampaignRuntimeFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM && reply == "SCENE") {
            trialJson.writeValueAsString(SceneOffer("SCENE", "Паромщик кивнул.", "Мост открыт."))
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun history(): List<CampaignEvent> {
        var result = emptyList<CampaignEvent>()
        useStore { result = it.history(base, -1, revision) }
        return result
    }

    @Test
    fun publicCommittedNarrationKeepsItsExactRevisionWithoutPrintingPlayerWords() {
        launch()
        reply = "SCENE"
        say("Не произношу секретное слово «Чайка».")
        val stored = history()
        val report = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(campaignTimeline(stored, revision))
        val last = report.required("frames").last()
        assertEquals(revision, last.required("revision").longValue())
        assertEquals(revision - 1, last.required("previousRevision").longValue())
        assertEquals("Мост открыт.", last.required("publicEvents").single().required("development").textValue())
        assertFalse(report.toString().contains("Чайка"))
        assertFalse(report.toString().contains("input"))
        assertEquals(stored, history())
    }

    @Test
    fun anExactEarlierRevisionStillVerifiesEveryLaterEvent() {
        launch()
        reply = "SCENE"
        say("Выхожу на мост.")
        val stored = history()
        val report = campaignTimeline(stored, 2)
        assertEquals(revision, report["verifiedThrough"])
        assertEquals(listOf(1L, 2L), (report["frames"] as List<*>).map { (it as Map<*, *>)["revision"] })
        val bad = stored.dropLast(1) + stored.last().copy(input = "{}")
        assertThrows(IllegalArgumentException::class.java) { campaignTimeline(bad, 2) }
        assertThrows(IllegalArgumentException::class.java) { campaignTimeline(stored, 0) }
        assertThrows(IllegalArgumentException::class.java) { campaignTimeline(stored, revision + 1) }
        assertEquals(stored, history())
    }

    @Test
    fun objectSelectionKeepsCausalVersionsAndCannotBypassObjectIntegrity() {
        launch()
        reply = "SHORT"
        say("Отдыхаю час.")
        send(CampaignVerb.CONFIRM)
        val stored = history()
        val report = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(campaignTimeline(stored, revision, "clock:world"))
        val frames = report.required("frames")
        assertEquals(2, frames.size())
        val change = frames.last().required("objects").single()
        assertEquals("modified", change.required("change").textValue())
        assertEquals(2L, change.required("previousRevision").longValue())
        val field = change.required("fields").single()
        assertEquals(listOf("minute"), field.required("path").map { it.textValue() })
        assertEquals(0L, field.required("before").longValue())
        assertEquals(60L, field.required("after").longValue())
        val bad = stored.dropLast(1) + stored.last().copy(objects = emptyList())
        assertThrows(IllegalArgumentException::class.java) { campaignTimeline(bad, 2, "clock:world") }
        val absent = campaignTimeline(stored, revision, "resident:nonexistent")["frames"] as List<*>
        assertTrue(absent.isEmpty())
    }

    @Test
    fun importedStateIsABaselineWithoutInventedPublicEventsOrAchievements() {
        launch()
        reply = "SCENE"
        say("Выхожу на мост.")
        val state = CampaignChronicle.restore(history())
        val imported = CampaignEvent(
            state.base.revision,
            "import-$revision",
            who,
            "IMPORT",
            "{}",
            CampaignDelta.encode(null, state),
            CampaignObjects.changes(null, state),
        )
        val report = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(campaignTimeline(listOf(imported), revision))
        val frame = report.required("frames").single()
        assertTrue(frame.required("importBaseline").booleanValue())
        assertTrue(frame.required("publicEvents").isEmpty)
        assertTrue(frame.required("evidence").all { it.isEmpty })
        assertThrows(IllegalArgumentException::class.java) { campaignTimeline(listOf(imported), revision - 1) }
        assertEquals("UNKNOWN", report.required("limitations").required("bossTyping").textValue())
    }
}
