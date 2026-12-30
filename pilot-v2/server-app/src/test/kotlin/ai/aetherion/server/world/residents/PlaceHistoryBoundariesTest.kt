package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PlaceHistoryBoundariesTest : LocalAccountsFixture() {
    @Test
    fun threeDaysIncludesTheBoundaryButNotOneMinuteMore() {
        previousHours = "72"
        fundedSolo()
        topic = "NEWS_OPENING"
        assertTrue(secret in ask("Дина, что случилось?"))
        val history = requireNotNull(saved().placeHistory)
        assertTrue(history.known(FIRST_PLACE, ResidentKey.OPENING, 1).isEmpty())
        depart()
        vote()
        back()
        vote()
        val news = ask("Дина, что случилось?")
        assertTrue(visible in news)
        assertFalse(secret in news)
        val track = requireNotNull(saved().placeHistory)
        assertEquals(listOf(track.reports.last().key()), track.hearings.last().reports)
        assertEquals(secret, track.reports.first().account)
    }

    @Test
    fun invalidReportsDoNotAdvanceTimeOrLoseTheVoteAndRetryCommitsOnce() {
        fundedSolo()
        depart()
        vote()
        back()
        val pending = saved()
        val request = cmd(CampaignVerb.CONFIRM)
        development = development + ("witness" to "NONE")
        assertThrows(StorageFailure.Unavailable::class.java) { vote() }
        assertEquals(pending, saved())
        assertEquals(2, arrivals.size)
        assertEquals("EMPTY_RETURN", trialJson.readTree(arrivals.last()).path("validationError").asText())
        development = mapOf("witness" to "NONE", "change" to "", "opportunity" to "")
        val view = vote()
        assertEquals(view, run(request))
        assertEquals(3, arrivals.size)
        assertEquals(4L, saved().minute)
        assertTrue(requireNotNull(saved().placeHistory).reports.all { it.source == ReportSource.BEFORE })
        assertFalse(visible in view.toString())
    }

    @Test
    fun answersStayWithTheAskingSeatAndNeverAppearOnTheCurtain() {
        assemble()
        topic = "NEWS_OPENING"
        assertTrue(secret in ask("Дина, что изменилось?"))
        val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("revision", "phase", "seat"), curtain.keys)
        assertFalse(secret in reveal("p2").toString())
        assertFalse(secret in run().toString())
        topic = "NEWS_CLARIFY"
        assertTrue("Уточните" in ask("Что нового?"))
        assertFalse(secret in run().toString())
        assertEquals(1, requireNotNull(saved().placeHistory).hearings.size)
    }

    @Test
    fun thePublicOpeningCannotBeReusedAsPrivateTestimony() {
        account = "ПОЛДЕНЬ!"
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
        assertEquals(2, drafts)
        account = secret
        fundedSolo()
        assertFalse(secret in run().toString())
    }

    @Test
    fun noWitnessFromAnUncreatedNeighbourOrIncompleteAccount() {
        witness = "FOURTH"
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
        assertEquals(2, drafts)
        witness = ""
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
        assertEquals(4, drafts)
        witness = "THIRD"
        fundedSolo()
        topic = "NEWS_THIRD"
        assertTrue(secret in ask("Мира, что изменилось?"))
        topic = "NEWS_OPENING"
        assertFalse(secret in ask("Дина, что изменилось?"))
    }
}
