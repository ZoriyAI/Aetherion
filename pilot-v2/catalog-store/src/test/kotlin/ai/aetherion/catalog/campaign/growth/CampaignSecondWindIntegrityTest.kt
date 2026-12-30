package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class CampaignSecondWindIntegrityTest {
    @Test
    fun `changed V13 checksum fails before reads migrate or create backup`() {
        val path = Files.createTempDirectory("aetherion-wind-checksum-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        createGrowthPredecessor(path, 13)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { it.executeUpdate("UPDATE flyway_schema_history SET checksum=0 WHERE version='13'") }
        }
        val before = fileHash(path)
        assertThrows(StorageFailure.Integrity::class.java) { SqliteCampaignStorageAdapter(path, backups).close() }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("13", queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("0", queryTestText(path, SECOND_WIND_VERBS_SQL))
    }

    @Test
    fun `new verb rows cannot replace V14 history and failed migration preserves both predecessor and backup`() {
        val path = Files.createTempDirectory("aetherion-wind-false-head-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 13)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use {
                it.executeUpdate("INSERT INTO campaign_verbs(verb) VALUES ('SECOND_WIND'),('TACTICAL_MIND')")
            }
        }
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertThrows(StorageFailure.Integrity::class.java) { storage.save(save.copy(stateVersion = 2), 1) }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        assertEquals(before, fileHash(path))
        assertEquals("13", queryTestText(path, GROWTH_VERSION_SQL))
        val backup = Files.list(backups).use { it.toList().single() }
        assertEquals("13", queryTestText(backup, GROWTH_VERSION_SQL))
        assertEquals("2", queryTestText(backup, SECOND_WIND_VERBS_SQL))
        assertEquals("1", queryTestText(backup, "SELECT state_version FROM campaign_saves"))
    }

    @Test
    fun `failed second dictionary insert rolls back the first insert and retains a readable V13 backup`() {
        val path = Files.createTempDirectory("aetherion-wind-partial-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 13)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { it.executeUpdate("INSERT INTO campaign_verbs(verb) VALUES ('TACTICAL_MIND')") }
        }
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertThrows(StorageFailure.Integrity::class.java) { storage.save(save.copy(stateVersion = 2), 1) }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
        }
        assertEquals("13", queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("1", queryTestText(path, SECOND_WIND_VERBS_SQL))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_verbs WHERE verb='SECOND_WIND'"))
        val backup = Files.list(backups).use { it.toList().single() }
        assertEquals("13", queryTestText(backup, GROWTH_VERSION_SQL))
        assertEquals("1", queryTestText(backup, SECOND_WIND_VERBS_SQL))
        DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
            assertEquals(save, loadSave(connection, save.campaignId))
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }
}
