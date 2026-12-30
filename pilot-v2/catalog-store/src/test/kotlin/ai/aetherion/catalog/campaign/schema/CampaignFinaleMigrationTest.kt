package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.StorageFailure
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignFinaleMigrationTest {
    @Test
    fun `V11 reads retain original bytes and first finale write preserves readable predecessor`() {
        val path = Files.createTempDirectory("aetherion-finale-v11-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createFinalePredecessor(path)
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 1))
            storage.transaction { assertEquals(save, it.load(save.campaignId)) }
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("11", queryTestText(path, FINALE_VERSION_SQL))
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        val session = queryTestText(path, "SELECT session_id FROM campaign_sessions")
        appendFinaleAndReopen(path, backups, save)
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(session, queryTestText(path, "SELECT session_id FROM campaign_sessions"))
        assertFinaleBackup(path, backups, save)
    }

    @Test
    fun `invalid finale event rolls back snapshot and history then valid retry persists`() {
        val path = Files.createTempDirectory("aetherion-finale-rollback-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createFinalePredecessor(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction {
                    it.save(save.copy(stateVersion = 2, payload = "uncommitted"), 1)
                    it.appendEvent(save.campaignId, historyEvent(2, "FINALE").copy(input = "[]"))
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        appendFinaleAndReopen(path, backups, save)
        assertEquals(1L, Files.list(backups).use { it.count() })
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }
}

private const val FINALE_VERSION_SQL = "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"

private fun createFinalePredecessor(path: Path): CampaignSave {
    Flyway.configure().dataSource("jdbc:sqlite:${path.toUri()}", null, null).locations("classpath:db/migration")
        .target("11").cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.configureSafety()
        connection.autoCommit = false
        writeSave(connection, save, null)
        appendCampaignEvent(connection, save.campaignId, historyEvent(1, "CREATE"))
        connection.commit()
    }
    return save
}

private fun appendFinaleAndReopen(path: Path, backups: Path, save: CampaignSave) {
    val next = save.copy(stateVersion = 2, payload = "accepted finale")
    val finale = historyEvent(2, "FINALE").copy(input = """{"decision":"PROPOSE"}""")
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            it.save(next, 1)
            it.appendEvent(save.campaignId, finale)
        }
    }
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(next, storage.load(save.campaignId))
        assertEquals(listOf(historyEvent(1, "CREATE"), finale), storage.history(save.campaignId, -1, 2))
    }
}

private fun assertFinaleBackup(path: Path, backups: Path, save: CampaignSave) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, FINALE_VERSION_SQL))
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_verbs WHERE verb='FINALE'"))
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals("11", queryTestText(backup, FINALE_VERSION_SQL))
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM campaign_verbs WHERE verb='FINALE'"))
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
        assertEquals(save, loadSave(connection, save.campaignId))
        assertEquals(listOf(historyEvent(1, "CREATE")), readCampaignHistory(connection, save.campaignId, -1, 1))
    }
}
