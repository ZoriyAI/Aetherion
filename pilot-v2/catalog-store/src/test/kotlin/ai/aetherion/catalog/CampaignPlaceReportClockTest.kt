package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class CampaignPlaceReportClockTest {
    @Test
    fun `known clock accepts one and seventy two hours before and exact return minute with maximum text lengths`() = withReportCampaign {
            path,
            storage,
        ->
        val reports = listOf(
            placeReport(2, reportImage(minute = 60)),
            placeReport(3, reportImage(minute = -4200).replace("The bridge was repaired", "a".repeat(220))),
            placeReport(4, reportImage("RETURN", 120, "o".repeat(160))),
        )
        reports.forEachIndexed { index, report ->
            val revision = index + 2L
            val save = sampleSave().copy(stateVersion = revision)
            storage.transaction {
                it.save(save, revision - 1)
                it.appendEvent(
                    save.campaignId,
                    historyEvent(revision, "CONFIRM", objects = listOf(report)).copy(delta = """{"worldMinute":120}"""),
                )
            }
        }
        assertEquals("3", queryTestText(path, "SELECT count(*) FROM campaign_place_report_trail"))
        assertEquals("220", queryTestText(path, "SELECT length(account) FROM campaign_place_report_trail WHERE revision=3"))
        assertEquals("160", queryTestText(path, "SELECT length(opportunity) FROM campaign_place_report_trail WHERE revision=4"))
    }
}
