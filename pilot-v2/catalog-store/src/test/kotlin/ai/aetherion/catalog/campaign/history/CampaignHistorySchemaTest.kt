package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.ObjectVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager
import java.sql.SQLException

class CampaignHistorySchemaTest {
    @Test
    fun `normalized numeric identities show origin predecessor UTC observation and immutable rows`() {
        val retained = Files.createTempDirectory("aetherion-history-schema-")
        val path = retained.resolve("saves.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        val first = ObjectVersion("weapon-1", "WEAPON", "weapon:dagger", null, """{"image":"initial"}""")
        val second = first.copy(key = "weapon-2")
        SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.transaction { tx ->
                tx.save(save)
                tx.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = listOf(first, second)))
                tx.save(save.copy(stateVersion = 2), 1)
                tx.appendEvent(save.campaignId, historyEvent(2, "SPEAK", objects = listOf(first.copy(state = null))))
            }
        }
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_object_bases"))
        assertEquals(
            "1:2:1",
            queryTestText(
                path,
                "SELECT first_revision || ':' || revision || ':' || previous_revision FROM campaign_object_trail WHERE revision = 2",
            ),
        )
        assertEquals(
            "1:2",
            queryTestText(
                path,
                "SELECT first_revision || ':' || latest_revision FROM campaign_object_lifetimes WHERE object_key = 'weapon-1'",
            ),
        )
        assertTrue(queryTestText(path, "SELECT created_at FROM campaign_game_lifetimes").endsWith("Z"))
        assertHistoryRowProtection(path)
    }

    @Test
    fun `foreign keys reject numeric links crossing independent games`() {
        val retained = Files.createTempDirectory("aetherion-history-cross-game-")
        val path = retained.resolve("saves.sqlite")
        val left = sampleSave("left").copy(stateVersion = 1)
        val right = left.copy(campaignId = CampaignId("right"))
        val obj = ObjectVersion("weapon", "WEAPON", null, null, """{"image":"initial"}""")
        SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.transaction { tx ->
                listOf(left, right).forEach { save ->
                    tx.save(save)
                    tx.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = listOf(obj)))
                }
            }
        }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.configureSafety()
            val failure = assertThrows(SQLException::class.java) {
                connection.createStatement().use { query ->
                    query.executeUpdate(
                        "INSERT INTO campaign_object_versions(object_pk,event_pk,previous_version_pk,ordinal,state) " +
                            "SELECT r.object_pk,l.event_pk,r.version_pk,1,'{}' " +
                            "FROM campaign_object_trail l CROSS JOIN campaign_object_trail r " +
                            "WHERE l.campaign_id='left' AND r.campaign_id='right'",
                    )
                }
            }
            assertTrue(failure.message.orEmpty().contains("cross-game"))
            assertEquals("2", queryTestText(connection, "SELECT count(*) FROM campaign_object_versions"))
        }
    }

    @Test
    fun `import observation does not invent historic creation time`() {
        val retained = Files.createTempDirectory("aetherion-import-time-")
        val path = retained.resolve("saves.sqlite")
        val save = sampleSave().copy(stateVersion = 4)
        SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.transaction { tx ->
                tx.save(save)
                tx.appendEvent(
                    save.campaignId,
                    historyEvent(
                        4,
                        "IMPORT",
                        objects = listOf(ObjectVersion("hero", "HERO", "class:fighter", null, """{"image":"known"}""")),
                    ),
                )
            }
        }
        listOf("campaign_game_lifetimes", "campaign_session_lifetimes", "campaign_object_lifetimes").forEach { table ->
            assertEquals("unknown", queryTestText(path, "SELECT coalesce(created_at, 'unknown') FROM $table"))
            assertTrue(queryTestText(path, "SELECT observed_at FROM $table").endsWith("Z"))
        }
    }
}

private fun assertHistoryRowProtection(path: java.nio.file.Path) {
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.configureSafety()
        listOf("campaign_events", "campaign_objects", "campaign_object_versions", "campaign_identity", "campaign_sessions")
            .forEach { table ->
                val primary = queryTestText(connection, "SELECT name FROM pragma_table_info('$table') WHERE pk = 1")
                assertThrows(SQLException::class.java) {
                    connection.createStatement().use { it.executeUpdate("UPDATE $table SET $primary = $primary") }
                }
            }
        assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals(
            "0",
            queryTestText(
                connection,
                "SELECT count(*) FROM pragma_table_info('campaign_object_versions') WHERE name IN ('object_key','basis','kind')",
            ),
        )
    }
}
