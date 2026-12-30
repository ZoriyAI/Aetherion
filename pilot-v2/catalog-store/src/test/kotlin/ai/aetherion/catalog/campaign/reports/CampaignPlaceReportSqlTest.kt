package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignPlaceReportSqlTest {
    @Test
    fun `SQL rejects missing extra duplicate null malformed and incorrectly typed image fields`() = withReportCampaign { path, _ ->
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            val valid = reportImage()
            listOf(
                "{}", "[]", "not-json",
                valid.replace("\"place:origin\"", "null"), valid.replace("\"place:origin\"", "4"),
                valid.replace("\"place:origin\"", "\"missing\""), valid.replace("\"place:origin\"", "\"hero:p1\""),
                valid.replace("-60", "\"-60\""), valid.replace("-60", "-60.0"), valid.replace("-60", "true"),
                valid.replace("-60", "9223372036854775808"), valid.replace("-60", "null"),
                valid.replace("\"BEFORE\"", "null"), valid.replace("\"BEFORE\"", "\"UNKNOWN\""),
                valid.replace(
                    "The bridge was repaired",
                    " ",
                ),
                valid.replace("The bridge was repaired", "a\\u0000b"), valid.replace("The bridge was repaired", "x".repeat(221)),
                valid.replace("\"The bridge was repaired\"", "3"), valid.replace("\"opportunity\":\"\"", "\"opportunity\":null"),
                valid.replace("\"opportunity\":\"\"", "\"opportunity\":\"reward\""),
                valid.replace("}", ",\"extra\":true}"), valid.replace("}", ",\"minute\":-120}"),
                valid.replace(",\"opportunity\":\"\"", ""),
            ).forEach { rejectReportSql(c, it) }
        }
    }

    @Test
    fun `SQL rejects wrong witness event identity source and opportunity semantics`() = withReportCampaign { path, _ ->
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            listOf("hero:p1", "place:origin", "missing").forEach { rejectReportSql(c, reportImage(), parent = it) }
            listOf("SPEAK", "CANCEL", "REVEAL").forEach { rejectReportSql(c, reportImage(), verb = it) }
            listOf("wrong", "report:", "report:operation-3").forEach { rejectReportSql(c, reportImage(), key = it) }
            val returned = reportImage("RETURN", 4, "Visit the bridge")
            rejectReportSql(c, returned, verb = "ACCEPT")
            rejectReportSql(c, reportImage("RETURN", -1, "Visit the bridge"))
            rejectReportSql(c, reportImage("RETURN", 4))
            rejectReportSql(c, reportImage("RETURN", 4, " "))
            rejectReportSql(c, reportImage("RETURN", 4, "x".repeat(161)))
            rejectReportSql(c, returned.replace("place:origin", "place:next"))
        }
    }

    @Test
    fun `SQL checks known world clock and rejects out of window fractional hours and false return time`() = withReportCampaign { path, _ ->
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            listOf(121L, 120L, 61L, 59L, -4201L, Long.MIN_VALUE).forEach {
                rejectReportSql(c, reportImage(minute = it), worldMinute = 120)
            }
            rejectReportSql(c, reportImage("RETURN", 119, "Visit bridge"), worldMinute = 120)
            rejectReportSql(c, reportImage("RETURN", 121, "Visit bridge"), worldMinute = 120)
        }
    }

    @Test
    fun `projection has explicit foreign keys and rejects forged immutable values`() = withReportCampaign { path, storage ->
        appendReport(storage, 2, listOf(placeReport()))
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            assertEquals("3", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_list('campaign_place_reports')"))
            reportTamperSql().forEach { sql ->
                assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } }
            }
            assertEquals("1", queryTestText(c, "SELECT count(*) FROM campaign_place_reports"))
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }
}

private fun reportTamperSql() = listOf(
    "UPDATE campaign_place_reports SET minute=minute",
    "UPDATE campaign_place_report_sources SET source=source",
    "INSERT OR REPLACE INTO campaign_place_reports SELECT * FROM campaign_place_reports",
    "INSERT OR REPLACE INTO campaign_place_report_sources SELECT * FROM campaign_place_report_sources",
    "INSERT INTO campaign_place_reports SELECT version_pk,place_object_pk,source_pk,minute+1 FROM campaign_place_reports",
    "INSERT INTO campaign_place_reports SELECT version_pk,place_object_pk,999,minute FROM campaign_place_reports",
    "INSERT INTO campaign_place_reports SELECT 999,place_object_pk,source_pk,minute FROM campaign_place_reports",
    "INSERT INTO campaign_place_reports SELECT version_pk,999,source_pk,minute FROM campaign_place_reports",
    "INSERT INTO campaign_place_report_sources(source) VALUES ('UNKNOWN')",
)
