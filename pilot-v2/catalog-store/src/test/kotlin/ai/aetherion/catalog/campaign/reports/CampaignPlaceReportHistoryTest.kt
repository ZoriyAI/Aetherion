package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignPlaceReportHistoryTest {
    @Test
    fun `before and return reports preserve witness place source minute and exact images after reopen`() = withReportCampaign {
            path,
            storage,
        ->
        appendReport(storage, 2, listOf(placeReport()), "ACCEPT")
        val returned = placeReport(3, reportImage("RETURN", 4, "Inspect the repaired bridge"))
        appendReport(storage, 3, listOf(returned))
        assertEquals(
            "resident:opening:place:origin:BEFORE:-60:",
            queryTestText(
                path,
                "SELECT witness_key||':'||place_key||':'||source||':'||minute||':'||opportunity " +
                    "FROM campaign_place_report_trail WHERE revision=2",
            ),
        )
        assertEquals(
            "Inspect the repaired bridge",
            queryTestText(path, "SELECT opportunity FROM campaign_place_report_trail WHERE revision=3"),
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use {
            assertEquals(storage.history(sampleSave().campaignId, -1, 3), it.history(sampleSave().campaignId, -1, 3))
        }
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_place_reports"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `report has one immutable version including identical rewrites and removals`() = withReportCampaign { path, storage ->
        val report = placeReport()
        appendReport(storage, 2, listOf(report))
        listOf(report, report.copy(state = null), report.copy(state = reportImage(minute = -120))).forEach {
            assertThrows(StorageFailure.Unavailable::class.java) { appendReport(storage, 3, listOf(it)) }
        }
        assertEquals("2", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_place_reports"))
    }

    @Test
    fun `removed resident or place cannot witness a new report`() {
        listOf(journeyResident(), journeyPlace()).forEach { removed ->
            withReportCampaign { path, storage ->
                appendReport(storage, 2, listOf(removed.copy(state = null)))
                assertThrows(StorageFailure.Unavailable::class.java) { appendReport(storage, 3, listOf(placeReport(3))) }
                assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_place_reports"))
            }
        }
    }

    @Test
    fun `accepted new place can include earlier same-event resident image and initial report`() = withReportCampaign { path, storage ->
        val resident = journeyResident().copy(key = "resident:new")
        appendReport(storage, 2, listOf(resident, placeReport(parent = resident.key)), "ACCEPT")
        assertEquals("resident:new", queryTestText(path, "SELECT witness_key FROM campaign_place_report_trail"))
    }
}
