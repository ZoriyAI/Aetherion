package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignServiceIsolationTest {
    @Test
    fun `same local service and hire keys in separate games have independent clients and receipts`() = withServiceCampaign {
            path,
            storage,
        ->
        appendService(storage, 2, listOf(serviceContact()))
        appendService(storage, 3, listOf(serviceHire()), "CONFIRM")
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(
                right.campaignId,
                serviceEvent(1, "IMPORT", journeyObjects() + serviceContact(rate = "FAVOR") + serviceHire(price = 0)),
            )
        }
        assertEquals("2", queryTestText(path, "SELECT count(DISTINCT game_id) FROM campaign_hire_trail"))
        assertEquals("200", queryTestText(path, "SELECT price_cp FROM campaign_hire_trail WHERE campaign_id='contract-campaign'"))
        assertEquals("0", queryTestText(path, "SELECT price_cp FROM campaign_hire_trail WHERE campaign_id='right'"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `foreign numeric client witness and contact cannot be forged in normalized history`() = withServiceCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(right.campaignId, serviceEvent(1, "IMPORT", journeyObjects() + serviceContact()))
        }
        appendService(storage, 2, listOf(serviceContact()))
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            foreignServiceSql().forEach { sql ->
                assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } }
            }
            assertEquals("2", queryTestText(c, "SELECT count(*) FROM campaign_service_contacts"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM campaign_hires"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }

    @Test
    fun `contact existing only in another game cannot be used by local hire`() = withServiceCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(right.campaignId, serviceEvent(1, "IMPORT", journeyObjects() + serviceContact()))
        }
        assertThrows(StorageFailure.Integrity::class.java) {
            appendService(storage, 2, listOf(serviceHire(2)), "CONFIRM")
        }
        assertEquals("1", queryTestText(path, "SELECT state_version FROM campaign_saves WHERE campaign_id='contract-campaign'"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_hires"))
    }
}

private fun foreignServiceSql(): List<String> {
    val prefix = "INSERT INTO campaign_objects(game_pk,object_key,kind_pk,parent_object_pk,first_event_pk) "
    fun foreignParent(kind: String, parentKind: String, key: String) = prefix +
        "SELECT g.game_pk,'$key',(SELECT kind_pk FROM campaign_object_kinds WHERE kind='$kind')," +
        "(SELECT object_pk FROM campaign_object_trail WHERE campaign_id='right' AND kind='$parentKind')," +
        "(SELECT max(event_pk) FROM campaign_events WHERE game_pk=g.game_pk) " +
        "FROM campaign_identity g WHERE campaign_id='contract-campaign'"
    return listOf(
        foreignParent("SERVICE_CONTACT", "RESIDENT", serviceKey(3)),
        foreignParent("HIRE", "SERVICE_CONTACT", "hire:${serviceOperation(3)}"),
        "INSERT INTO campaign_service_contacts SELECT c.version_pk,foreign_client.object_pk,c.rate_pk " +
            "FROM campaign_service_contacts c JOIN campaign_object_trail local USING(version_pk) " +
            "JOIN campaign_object_trail foreign_client ON foreign_client.campaign_id='right' AND foreign_client.object_key='hero:p1' " +
            "WHERE local.campaign_id='contract-campaign'",
    )
}
