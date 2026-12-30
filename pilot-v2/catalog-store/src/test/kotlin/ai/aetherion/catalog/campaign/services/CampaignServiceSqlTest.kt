package ai.aetherion.catalog

import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignServiceSqlTest {
    @Test
    fun `contact rejects missing extra duplicate null malformed and incorrectly typed image fields atomically`() = withServiceCampaign {
            path,
            storage,
        ->
        invalidServiceImages().forEach { state -> rejectService(storage, serviceContact().copy(state = state), 2, "SPEAK") }
        assertEquals("1", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_service_contacts"))
        assertEquals("7", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    }

    @Test
    fun `hire rejects wrong daily price and numeric JSON representations atomically`() = withServiceCampaign { path, storage ->
        appendService(storage, 2, listOf(serviceContact()))
        val valid = hireImage()
        val images = listOf(
            "{}", "[]", "not-json", valid.replace("200", "20"), valid.replace("200", "0"), valid.replace("200", "-1"),
            valid.replace("200", "\"200\""), valid.replace("200", "200.0"), valid.replace("200", "true"),
            valid.replace("200", "null"), valid.replace("200", "9223372036854775808"),
            valid.replace("120", "-1"), valid.replace("120", "\"120\""), valid.replace("120", "120.0"),
            valid.replace("120", "false"), valid.replace("120", "null"), valid.replace("120", "9223372036854775808"),
            valid.replace("}", ",\"extra\":true}"), valid.replace("}", ",\"minute\":121}"),
        )
        images.forEach { state -> rejectService(storage, serviceHire().copy(state = state), 3, "CONFIRM") }
        assertEquals("2", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_hires"))
    }

    @Test
    fun `contact and hire enforce operation keys types parents and initial events`() = withServiceCampaign { _, storage ->
        listOf("service:", "service:" + "A".repeat(32), "service:" + "g".repeat(32), serviceKey(3)).forEach {
            rejectService(storage, serviceContact().copy(key = it), 2, "SPEAK")
        }
        listOf("hero:p1", "place:origin").forEach { rejectService(storage, serviceContact().copy(parent = it), 2, "SPEAK") }
        listOf("CONFIRM", "CANCEL", "ACCEPT").forEach { rejectService(storage, serviceContact(), 2, it) }
        rejectService(storage, serviceContact().copy(basis = "service:invented"), 2, "SPEAK")
        rejectService(storage, serviceContact(client = "hero:p2"), 2, "SPEAK")
        appendService(storage, 2, listOf(serviceContact()))
        listOf("hire:", "hire:" + "A".repeat(32), "hire:" + "g".repeat(32), "hire:${serviceOperation(4)}").forEach {
            rejectService(storage, serviceHire().copy(key = it), 3, "CONFIRM")
        }
        listOf("hero:p1", "resident:opening").forEach { rejectService(storage, serviceHire().copy(parent = it), 3, "CONFIRM") }
        listOf("SPEAK", "CANCEL", "ACCEPT").forEach { rejectService(storage, serviceHire(), 3, it) }
        rejectService(storage, serviceHire().copy(basis = "service:invented"), 3, "CONFIRM")
    }

    @Test
    fun `normalized projections and price dictionary reject replacement updates and forged rows`() = withServiceCampaign { path, storage ->
        appendService(storage, 2, listOf(serviceContact()))
        appendService(storage, 3, listOf(serviceHire()), "CONFIRM")
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            serviceTamperSql().forEach { sql ->
                assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } }
            }
            assertEquals("3", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_list('campaign_service_contacts')"))
            assertEquals("1", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_list('campaign_hires')"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }
}

private fun rejectService(storage: SqliteCampaignStorageAdapter, obj: ObjectVersion, revision: Long, verb: String) {
    assertThrows(StorageFailure.Unavailable::class.java, { appendService(storage, revision, listOf(obj), verb) }, obj.state ?: obj.key)
}

private fun invalidServiceImages(): List<String> {
    val valid = serviceImage()
    return listOf(
        "{}", "[]", "not-json", valid.replace("\"hero:p1\"", "null"), valid.replace("hero:p1", "hero:missing"),
        valid.replace("hero:p1", "resident:opening"), valid.replace("\"SKILLED\"", "null"), valid.replace("SKILLED", "UNKNOWN"),
        valid.replace("SKILLED", "UNTRAINED"),
        valid.replace("\"River guide\"", "3"), valid.replace("River guide", " "), valid.replace("River guide", "\\t\\n"),
        valid.replace("River guide", "x".repeat(61)), valid.replace("River guide", "a\\u0000b"),
        valid.replace("Guide us for one day", " "), valid.replace("Guide us for one day", "x".repeat(121)),
        valid.replace("Guide us for one day", "a\\u0000b"), valid.replace("\"river boat\"", "null"),
        valid.replace("river boat", "x".repeat(81)), valid.replace("river boat", "a\\u0000b"),
        valid.replace(",\"asset\":\"river boat\"", ""), valid.replace("}", ",\"extra\":true}"),
        valid.replace("}", ",\"client\":\"hero:p2\"}"),
    )
}

private fun serviceTamperSql() = listOf(
    "UPDATE campaign_service_contacts SET client_object_pk=client_object_pk",
    "UPDATE campaign_hires SET minute=minute",
    "UPDATE campaign_service_rates SET price_cp=price_cp",
    "INSERT OR REPLACE INTO campaign_service_contacts SELECT * FROM campaign_service_contacts",
    "INSERT OR REPLACE INTO campaign_hires SELECT * FROM campaign_hires",
    "INSERT OR REPLACE INTO campaign_service_rates SELECT * FROM campaign_service_rates",
    "INSERT INTO campaign_service_rates(rate,price_cp) VALUES ('OTHER',1)",
    "INSERT INTO campaign_hires SELECT version_pk,0,200 FROM campaign_service_contacts",
    "INSERT INTO campaign_service_contacts SELECT version_pk,client_object_pk,999 FROM campaign_service_contacts",
    "INSERT INTO campaign_hires(version_pk,minute,price_cp) VALUES (999,0,200)",
)
