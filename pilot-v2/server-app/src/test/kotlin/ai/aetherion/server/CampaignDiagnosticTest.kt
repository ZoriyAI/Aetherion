package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.sql.SQLException

internal class CampaignDiagnosticTest {
    private val rows = mutableListOf<String>()
    private val diagnostic = CampaignDiagnostic { rows += it }

    @Test
    fun transportAndProviderFormatHaveDifferentClosedCodesAndNoMessage() {
        val failures = listOf(
            ConnectException("Private path") to "PROVIDER_CONNECT",
            SocketTimeoutException("Private host") to "PROVIDER_TIMEOUT",
            IOException("Private buffer") to "PROVIDER_IO",
            IllegalArgumentException("Model response") to "PROVIDER_RESPONSE",
            IllegalStateException("Secret") to "PROVIDER_FAILURE",
        )
        for ((error, code) in failures) {
            val port = diagnostic.story(StoryPort { _, _ -> throw error })
            diagnostic.unavailable(assertThrows(StorageFailure.Unavailable::class.java) { port.propose(StoryRole.ACTIVITY, "Speech") })
            assertEquals("CAMPAIGN_FAILURE reason=$code lastRole=ACTIVITY", rows.last())
        }
    }

    @Test
    fun failedProposalIsDistinctFromDatabaseAndNextFrameHasNoLastRole() {
        val story = diagnostic.story(StoryPort { _, _ -> "broken" })
        val raw = story.propose(StoryRole.GM, "Private text")
        diagnostic.unavailable(assertThrows(StorageFailure.Unavailable::class.java) { modelOutput { trialJson.readTree(raw) } })
        diagnostic.unavailable(assertThrows(StorageFailure.Unavailable::class.java) { modelOutput { require(raw.isEmpty()) } })
        diagnostic.unavailable(SQLException("Private database"))
        CampaignDiagnostic { rows += it }.unavailable(StorageFailure.Integrity("Private game"))
        assertEquals(
            listOf(
                "CAMPAIGN_FAILURE reason=PROPOSAL_JSON lastRole=GM",
                "CAMPAIGN_FAILURE reason=PROPOSAL_REJECTED lastRole=GM",
                "CAMPAIGN_FAILURE reason=DATABASE lastRole=GM",
                "CAMPAIGN_FAILURE reason=INTEGRITY lastRole=NONE",
            ),
            rows,
        )
    }

    @Test
    fun reportingCannotBreakErrorDelivery() {
        CampaignDiagnostic { error("Broken sink") }.unavailable(Exception())
    }
}
