package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignHistoryMigrationTest {
    @Test
    fun `V2 remains byte identical through reads then first write backs up migrates imports and resumes`() {
        val retained = Files.createTempDirectory("aetherion-history-migration-")
        val path = retained.resolve("v2.sqlite")
        val backups = retained.resolve("backups")
        val url = "jdbc:sqlite:${path.toUri()}"
        Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
            .target("2").cleanDisabled(true).load().migrate()
        val save = sampleSave().copy(stateVersion = 8)
        DriverManager.getConnection(url).use { writeSave(it, save, null) }
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(emptyList<Any>(), storage.history(save.campaignId, -1, 8))
            assertNull(storage.gameId(save.campaignId))
            storage.transaction { assertEquals(save, it.load(save.campaignId)) }
        }
        assertEquals(before, fileHash(path))
        assertTrue(!Files.exists(backups))
        writeImportAndAssertReopen(path, backups, save)
    }

    @Test
    fun `game and initial session identities are independent durable and preserved in save backup copies`() {
        val retained = Files.createTempDirectory("aetherion-game-identity-")
        val path = retained.resolve("game.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        val backup = SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            assertNull(storage.gameId(save.campaignId))
            storage.transaction {
                it.save(save)
                it.appendEvent(save.campaignId, historyEvent(1, "CREATE"))
            }
            storage.backup().path
        }
        val gameId = queryTestText(path, "SELECT game_id FROM campaign_event_trail")
        val sessionId = queryTestText(path, "SELECT session_id FROM campaign_event_trail")
        assertTrue(gameId.matches(Regex("[0-9a-f]{32}")))
        assertTrue(sessionId.matches(Regex("[0-9a-f]{32}")))
        assertNotEquals(gameId, sessionId)
        assertSameSaveCopy(retained, backup, save.campaignId, gameId, sessionId)
        assertIndependentGame(retained, save, gameId)
    }
}

private fun writeImportAndAssertReopen(path: Path, backups: Path, save: ai.aetherion.domain.CampaignSave) {
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction { tx ->
            tx.appendEvent(save.campaignId, historyEvent(8, "IMPORT"))
            tx.save(save.copy(stateVersion = 9, payload = "changed"), 8)
            tx.appendEvent(save.campaignId, historyEvent(9, "SPEAK"))
        }
        assertNotNull(storage.gameId(save.campaignId))
    }
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals("2", queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("8", queryTestText(backup, "SELECT state_version FROM campaign_saves"))
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(listOf(historyEvent(8, "IMPORT"), historyEvent(9, "SPEAK")), storage.history(save.campaignId, -1, 9))
        assertEquals("changed", storage.load(save.campaignId)?.payload)
    }
}

private fun assertSameSaveCopy(retained: Path, backup: Path, id: CampaignId, gameId: String, sessionId: String) {
    val copied = retained.resolve("copy.sqlite")
    Files.copy(backup, copied)
    assertTrue(copied.toFile().setWritable(true))
    SqliteCampaignStorageAdapter(copied, retained.resolve("copy-backups")).use { storage ->
        assertEquals(gameId, storage.gameId(id))
        assertEquals(sessionId, queryTestText(copied, "SELECT session_id FROM campaign_event_trail"))
        assertNull(storage.gameId(CampaignId("absent")))
    }
}

private fun assertIndependentGame(retained: Path, save: ai.aetherion.domain.CampaignSave, gameId: String) {
    SqliteCampaignStorageAdapter(retained.resolve("independent.sqlite"), retained.resolve("other-backups")).use { storage ->
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(1, "CREATE"))
        }
        assertNotEquals(gameId, storage.gameId(save.campaignId))
    }
}
