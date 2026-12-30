package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.StorageFailure
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignSessionMigrationTest {
    @Test
    fun `V3 reads preserve bytes and identities then continuation backs up and opens another evening`() {
        val path = Files.createTempDirectory("aetherion-session-v3-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createLegacySessionSave(path, "3", 1)
        val before = fileHash(path)
        val originalSession = queryTestText(path, "SELECT session_id FROM campaign_sessions")
        val originalGame = queryTestText(path, "SELECT game_id FROM campaign_identity")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(originalGame, storage.gameId(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 1))
            storage.transaction { assertEquals(save, it.load(save.campaignId)) }
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction { tx ->
                tx.save(save.copy(stateVersion = 2), 1)
                tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
            }
        }
        assertEquals(originalGame, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(originalSession, queryTestText(path, "SELECT session_id FROM campaign_sessions WHERE start_revision=1"))
        assertNotEquals(originalSession, queryTestText(path, "SELECT session_id FROM campaign_sessions WHERE start_revision=2"))
        assertLegacyBackup(backups, "3", save)
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    }

    @Test
    fun `V2 import and continuation create two sessions on first accepted write without inventing old dates`() {
        val path = Files.createTempDirectory("aetherion-session-v2-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createLegacySessionSave(path, "2", 8)
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertNull(storage.gameId(save.campaignId))
            assertEquals(emptyList<Any>(), storage.history(save.campaignId, -1, 8))
        }
        assertEquals(before, fileHash(path))
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction { tx ->
                tx.appendEvent(save.campaignId, historyEvent(8, "IMPORT"))
                tx.save(save.copy(stateVersion = 9), 8)
                tx.appendEvent(save.campaignId, historyEvent(9, "CONTINUE"))
            }
        }
        assertEquals(
            "8:8,9:9",
            queryTestText(
                path,
                "SELECT group_concat(first_revision || ':' || latest_revision) " +
                    "FROM (SELECT * FROM campaign_session_lifetimes ORDER BY first_revision)",
            ),
        )
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_session_lifetimes WHERE created_at IS NULL"))
        assertLegacyBackup(backups, "2", save)
    }

    @Test
    fun `SQLite session insertion failure rolls back snapshot and event then restart permits retry`() {
        val path = Files.createTempDirectory("aetherion-session-write-failure-").resolve("save.sqlite")
        val save = createLegacySessionSave(path, "3", 1)
        openSaves(path, path.resolveSibling("backups"), deferHistory = false).close()
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use {
                it.execute("CREATE TABLE session_fault(enabled INTEGER NOT NULL) STRICT")
                it.execute("INSERT INTO session_fault VALUES (1)")
                it.execute(
                    "CREATE TRIGGER injected_session_fault BEFORE INSERT ON campaign_sessions " +
                        "WHEN (SELECT enabled FROM session_fault)=1 BEGIN SELECT RAISE(ABORT,'injected write fault'); END",
                )
            }
        }
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction { tx ->
                    tx.save(save.copy(stateVersion = 2), 1)
                    tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { it.executeUpdate("UPDATE session_fault SET enabled=0") }
        }
        assertSessionRetry(path, save)
    }
}

private fun createLegacySessionSave(path: Path, version: String, revision: Long): CampaignSave {
    val url = "jdbc:sqlite:${path.toUri()}"
    Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
        .target(version).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = revision)
    DriverManager.getConnection(url).use { connection ->
        connection.configureSafety()
        connection.autoCommit = false
        writeSave(connection, save, null)
        if (version == "3") appendCampaignEvent(connection, save.campaignId, historyEvent(revision, "CREATE"))
        connection.commit()
    }
    return save
}

private fun assertLegacyBackup(backups: Path, version: String, save: CampaignSave) {
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version, queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
        assertEquals(save, loadSave(it, save.campaignId))
    }
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
}

private fun assertSessionRetry(path: Path, save: CampaignSave) {
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        storage.transaction { tx ->
            tx.save(save.copy(stateVersion = 2), 1)
            tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
        }
    }
    assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
}
