package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.sql.SQLException

class CampaignHistoryTimestampTest {
    @Test
    fun `UTC suffix rejects garbage impossible dates and invalid clock fields`() = withIntegrityConnection { connection ->
        val invalid = listOf(
            "garbageZ", "2026-02-29T12:00:00Z", "1900-02-29T12:00:00Z", "2026-04-31T12:00:00Z",
            "2026-13-01T00:00:00Z", "2026-00-01T00:00:00Z", "2026-12-00T00:00:00Z",
            "2026-12-27T24:00:00Z", "2026-12-27T12:60:00Z", "2026-12-27T12:00:60Z",
            "abcd-ef-ghTij:kl:mnZ", "2026-12-27 12:00:00Z", "2026-12-27T12:00:00+00:00",
            "2026-12-27T12:00:00+03:00", "2026-12-27T12:00:00.Z", "2026-12-27T12:00:00.1xZ",
            "2026-12-27T12:00:00Ztail", "2026-12-27T12:00:00Z\u0000tail", "2026-12-27T12:00:00.1\u0000Z",
        )
        invalid.forEach { timestamp ->
            val failure = assertThrows(SQLException::class.java, { insertIntegrityEvent(connection, timestamp = timestamp) }, timestamp)
            assertTrue(failure.message.orEmpty().contains("valid UTC timestamp"), failure.message)
        }
        assertEquals("1", queryTestText(connection, "SELECT count(*) FROM campaign_events"))
    }

    @Test
    fun `valid UTC seconds milliseconds and precise fractions retain exact text`() = withIntegrityConnection { connection ->
        val valid = listOf(
            "2026-12-27T00:00:00Z",
            "2024-02-29T23:59:59Z",
            "2000-02-29T12:00:00Z",
            "2026-12-27T12:00:00.1Z",
            "2026-12-27T12:00:00.123Z",
            "2026-12-27T12:00:00.123456789Z",
        )
        valid.forEach { timestamp ->
            val before = connection.setSavepoint()
            insertIntegrityEvent(connection, timestamp = timestamp)
            assertEquals(timestamp, queryTestText(connection, "SELECT created_at FROM campaign_events WHERE revision=2"))
            connection.rollback(before)
        }
        val failure = assertThrows(SQLException::class.java) {
            connection.createStatement().use { it.executeUpdate("UPDATE campaign_events SET created_at='garbageZ'") }
        }
        assertTrue(failure.message.orEmpty().contains("immutable campaign history"))
    }
}
