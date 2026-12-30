package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class CampaignGrowthMigrationTest {
    @Test
    fun `V12 reads retain bytes and first growth write preserves readable predecessor and identities`() {
        val path = Files.createTempDirectory("aetherion-growth-v12-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path)
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        val session = queryTestText(path, "SELECT session_id FROM campaign_sessions")
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(game, storage.gameId(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 1))
            storage.transaction { assertEquals(save, it.load(save.campaignId)) }
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("12", queryTestText(path, GROWTH_VERSION_SQL))
        appendGrowthAndReopen(path, backups, save)
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(session, queryTestText(path, "SELECT session_id FROM campaign_sessions"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
        assertGrowthPredecessorBackup(path, backups, save)
    }

    @Test
    fun `invalid growth event rolls back snapshot and history then valid retry persists once`() {
        val path = Files.createTempDirectory("aetherion-growth-rollback-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction {
                    it.save(save.copy(stateVersion = 2, payload = "uncommitted"), 1)
                    it.appendEvent(save.campaignId, historyEvent(2, "GROWTH").copy(input = "[]"))
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        appendGrowthAndReopen(path, backups, save)
        assertGrowthPredecessorBackup(path, backups, save)
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_event_trail WHERE verb='GROWTH'"))
    }

    @Test
    fun `changed applied V12 checksum fails before reads can migrate or create backup`() {
        val path = Files.createTempDirectory("aetherion-growth-checksum-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        createGrowthPredecessor(path)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { it.executeUpdate("UPDATE flyway_schema_history SET checksum=0 WHERE version='12'") }
        }
        val before = fileHash(path)
        assertThrows(StorageFailure.Integrity::class.java) { SqliteCampaignStorageAdapter(path, backups).close() }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("12", queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("0", queryTestText(path, GROWTH_VERB_SQL))
    }

    @Test
    fun `growth dictionary row alone cannot mark V12 migrated and failed migration preserves predecessor`() {
        val path = Files.createTempDirectory("aetherion-growth-false-head-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { it.executeUpdate("INSERT INTO campaign_verbs(verb) VALUES ('GROWTH')") }
        }
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertThrows(StorageFailure.Integrity::class.java) { storage.save(save.copy(stateVersion = 2), 1) }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        assertEquals(before, fileHash(path))
        assertEquals("12", queryTestText(path, GROWTH_VERSION_SQL))
        val backup = Files.list(backups).use { it.toList().single() }
        assertEquals("12", queryTestText(backup, GROWTH_VERSION_SQL))
        assertEquals("1", queryTestText(backup, GROWTH_VERB_SQL))
        assertEquals("1", queryTestText(backup, "SELECT state_version FROM campaign_saves"))
    }
}
