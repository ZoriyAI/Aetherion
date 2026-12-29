package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.SQLException

class CampaignHistoryIntegrityTest {
    @Test
    fun `V6 rejects every non-object input delta and non-null image including opaque clients`() = withIntegrityConnection { connection ->
        val invalid = listOf(
            "", " ", "opaque", "{broken", "[]", "null", "true", "false", "0", "\"text\"", "{\"a\":1,}", "{}\u0000garbage", "{}\u0000",
        )
        invalid.forEach { value ->
            val input = assertThrows(SQLException::class.java) { insertIntegrityEvent(connection, input = value) }
            assertTrue(input.message.orEmpty().contains("event input must be a JSON object"))
            val delta = assertThrows(SQLException::class.java) { insertIntegrityEvent(connection, delta = value) }
            assertTrue(delta.message.orEmpty().contains("event delta must be a JSON object"))
        }
        insertIntegrityEvent(connection)
        invalid.forEach { value ->
            val image = assertThrows(SQLException::class.java) { insertIntegrityVersion(connection, value) }
            assertTrue(image.message.orEmpty().contains("object version state must be a JSON object"))
        }
        assertEquals(
            SAVE_SCHEMA_VERSION.toString(),
            queryTestText(connection, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"),
        )
        assertEquals("1", queryTestText(connection, "SELECT count(*) FROM campaign_object_versions"))
    }

    @Test
    fun `object images and SQL NULL tombstones retain the initial image requirement`() = withIntegrityConnection { connection ->
        insertIntegrityEvent(connection, input = " {\"nested\":{}} ", delta = "{}")
        for (image in listOf(null, " {\"minute\":30} ")) {
            val before = connection.setSavepoint()
            insertIntegrityVersion(connection, image)
            assertEquals(
                image ?: "SQL-NULL",
                queryTestText(
                    connection,
                    "SELECT coalesce(state,'SQL-NULL') FROM campaign_object_versions ORDER BY version_pk DESC LIMIT 1",
                ),
            )
            connection.rollback(before)
        }
        connection.createStatement().use {
            it.executeUpdate(
                "INSERT INTO campaign_objects(game_pk,object_key,kind_pk,first_event_pk) " +
                    "SELECT game_pk,'new-clock',kind_pk,(SELECT max(event_pk) FROM campaign_events) FROM campaign_objects",
            )
            val failure = assertThrows(SQLException::class.java) {
                it.executeUpdate(
                    "INSERT INTO campaign_object_versions(object_pk,event_pk,ordinal,state) " +
                        "SELECT object_pk,first_event_pk,1,NULL FROM campaign_objects WHERE object_key='new-clock'",
                )
            }
            assertTrue(failure.message.orEmpty().contains("initial image"))
        }
    }

    @Test
    fun `invalid new event rolls back changed mutable snapshot and preserves immutable history`() {
        val path = Files.createTempDirectory("aetherion-history-v6-rollback-").resolve("save.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        val created = historyEvent(1, "CREATE")
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction {
                it.save(save)
                it.appendEvent(save.campaignId, created)
            }
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction {
                    it.save(save.copy(stateVersion = 2, payload = "changed"), 1)
                    it.appendEvent(save.campaignId, historyEvent(2, "SPEAK").copy(input = "opaque old client"))
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(created), storage.history(save.campaignId, -1, 2))
        }
    }
}
