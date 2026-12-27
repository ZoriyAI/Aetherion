package ai.aetherion.catalog

import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignWorkSqlTest {
    @Test
    fun `order rejects incorrect JSON fields integer forms duration and timer bounds atomically`() = withWorkCampaign { path, storage ->
        invalidWorkImages().forEach { rejectWork(storage, workOrder().copy(state = it)) }
        listOf(119L, 1551L, Long.MAX_VALUE).forEach { minute ->
            rejectWork(storage, workOrder(minute = minute), minute = minute)
        }
        assertEquals("3", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    }

    @Test
    fun `order enforces confirmation operation owner seat parent basis and local living recipient`() = withWorkCampaign { path, storage ->
        listOf("work:", "work:" + "A".repeat(32), "work:" + "g".repeat(32), "work:${serviceOperation(5)}").forEach {
            rejectWork(storage, workOrder().copy(key = it))
        }
        listOf("hero:p1", "resident:opening", serviceKey()).forEach { rejectWork(storage, workOrder().copy(parent = it)) }
        rejectWork(storage, workOrder().copy(basis = "invented"))
        listOf("SPEAK", "CANCEL", "ACCEPT").forEach { rejectWork(storage, workOrder(), verb = it) }
        rejectWork(storage, workOrder(), seat = "p2")
        appendWork(storage, 4, listOf(journeyHero("place:next")), verb = "SPEAK")
        rejectWork(storage, workOrder(5), revision = 5)
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    }

    @Test
    fun `missing hero place cannot imply arbitrary site and explicit null remains invalid`() {
        listOf("{}", """{"place":null}""").forEach { state ->
            withWorkCampaign { _, storage ->
                if (state == "{}") {
                    appendWork(storage, 4, listOf(journeyHero().copy(state = state)), verb = "SPEAK")
                    rejectWork(storage, workOrder(5), revision = 5)
                } else {
                    rejectWork(storage, journeyHero().copy(state = state))
                }
            }
        }
    }

    @Test
    fun `result rejects wrong order key status JSON types premature event and changed scheduled end`() = withWorkCampaign { path, storage ->
        appendWork(storage, 4, listOf(workOrder()))
        val valid = requireNotNull(workResult().state)
        val invalid = listOf(
            "{}", "[]", "not-json", valid.replace("130", "129"), valid.replace("130", "131"),
            valid.replace("130", "\"130\""), valid.replace("130", "130.0"), valid.replace("130", "null"),
            valid.replace("130", "9223372036854775808"), valid.replace("DONE", "RUNNING"),
            valid.replace("\"DONE\"", "null"), valid.replace("\"DONE\"", "true"),
            valid.replace("}", ",\"minute\":130}"), valid.replace("}", ",\"extra\":1}"),
        )
        invalid.forEach { rejectWork(storage, workResult().copy(state = it), revision = 5, minute = 200) }
        rejectWork(storage, workResult(), revision = 5, minute = 129)
        rejectWork(storage, workResult().copy(key = "result:${serviceOperation(5)}"), revision = 5, minute = 200)
        rejectWork(storage, workResult().copy(parent = "hire:${serviceOperation(3)}"), revision = 5, minute = 200)
        rejectWork(storage, workResult().copy(basis = "invented"), revision = 5, minute = 200)
        assertEquals("4", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_results"))
    }

    @Test
    fun `projection rows and dictionaries reject replacement forged foreign keys and updates`() = withWorkCampaign { path, storage ->
        appendWork(storage, 4, listOf(workOrder()))
        appendWork(storage, 5, listOf(workResult()), 130)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            workTamperSql().forEach { sql ->
                assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } }
            }
            assertEquals("3", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_list('campaign_work_orders')"))
            assertEquals("2", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_list('campaign_work_results')"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }
}

private fun rejectWork(
    storage: SqliteCampaignStorageAdapter,
    obj: ObjectVersion,
    revision: Long = 4,
    minute: Long = 120,
    verb: String = "CONFIRM",
    seat: String = "p1",
) {
    assertThrows(StorageFailure.Unavailable::class.java) { appendWork(storage, revision, listOf(obj), minute, verb, seat) }
}

private fun invalidWorkImages(): List<String> {
    val valid = requireNotNull(workOrder().state)
    return listOf(
        "{}", "[]", "not-json", valid.replace("\"resident:opening\"", "null"), valid.replace("resident:opening", "hero:p1"),
        valid.replace("120", "\"120\""), valid.replace("120", "120.0"), valid.replace("120", "null"),
        valid.replace("120", "9223372036854775808"), valid.replace("10}", "2}"), valid.replace("10}", "0}"),
        valid.replace("10}", "\"10\"}"), valid.replace("10}", "10.0}"), valid.replace("10}", "true}"),
        valid.replace("}", ",\"minutes\":10}"), valid.replace("}", ",\"extra\":true}"),
    )
}

private fun workTamperSql() = listOf(
    "UPDATE campaign_work_orders SET minute=minute",
    "UPDATE campaign_work_results SET minute=minute",
    "UPDATE campaign_work_durations SET minutes=minutes",
    "UPDATE campaign_work_statuses SET status=status",
    "INSERT OR REPLACE INTO campaign_work_orders SELECT * FROM campaign_work_orders",
    "INSERT OR REPLACE INTO campaign_work_results SELECT * FROM campaign_work_results",
    "INSERT OR REPLACE INTO campaign_work_durations SELECT * FROM campaign_work_durations",
    "INSERT OR REPLACE INTO campaign_work_statuses SELECT * FROM campaign_work_statuses",
    "INSERT INTO campaign_work_orders SELECT version_pk,recipient_object_pk,minute,999 FROM campaign_work_orders",
    "INSERT INTO campaign_work_results(version_pk,minute,status_pk) VALUES (999,130,1)",
)
