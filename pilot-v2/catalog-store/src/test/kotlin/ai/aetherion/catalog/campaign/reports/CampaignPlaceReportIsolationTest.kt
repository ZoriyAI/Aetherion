package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignPlaceReportIsolationTest {
    @Test
    fun `same local report keys in independent games remain isolated and foreign place cannot be resolved`() = withReportCampaign {
            path,
            storage,
        ->
        appendReport(storage, 2, listOf(placeReport()))
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(
                right.campaignId,
                historyEvent(
                    1,
                    "IMPORT",
                    objects =
                    journeyObjects() + journeyPlace("only-in-another-game") + placeReport(),
                ),
            )
        }
        assertEquals("2", queryTestText(path, "SELECT count(DISTINCT game_id) FROM campaign_place_report_trail"))
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_place_report_trail WHERE object_key='report:operation-2'"))
        val missing = placeReport(3, reportImage().replace("place:origin", "only-in-another-game"))
        assertThrows(StorageFailure.Unavailable::class.java) { appendReport(storage, 3, listOf(missing)) }
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_place_reports"))
    }

    @Test
    fun `numeric foreign resident parent and non-report version projection are rejected`() = withReportCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(right.campaignId, historyEvent(1, "CREATE", objects = journeyObjects()))
        }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            assertThrows(SQLException::class.java) {
                c.createStatement().use { it.executeUpdate(foreignReportParentSql()) }
            }
            assertThrows(SQLException::class.java) {
                c.createStatement().use {
                    it.executeUpdate(
                        "INSERT INTO campaign_place_reports SELECT version_pk,object_pk,1,-60 " +
                            "FROM campaign_object_trail WHERE kind='PLACE'",
                    )
                }
            }
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM campaign_place_reports"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }

    @Test
    fun `report cannot introduce a catalogue basis`() = withReportCampaign { path, storage ->
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendReport(storage, 2, listOf(placeReport().copy(basis = "fictional:prototype")))
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_object_bases"))
    }
}

private fun foreignReportParentSql() = "INSERT INTO campaign_objects(game_pk,object_key,kind_pk,parent_object_pk,first_event_pk) " +
    "SELECT g.game_pk,'report:foreign',(SELECT kind_pk FROM campaign_object_kinds WHERE kind='PLACE_REPORT')," +
    "(SELECT object_pk FROM campaign_object_trail WHERE campaign_id='right' AND kind='RESIDENT')," +
    "(SELECT event_pk FROM campaign_events WHERE game_pk=g.game_pk) " +
    "FROM campaign_identity g WHERE campaign_id='contract-campaign'"
