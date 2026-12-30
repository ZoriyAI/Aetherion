package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException

class SaveRecoveryTest {
    @Test
    fun `WAL save reopens with pending state and a consistent backup restores independently`() {
        val retained = Files.createTempDirectory("aetherion-wal-recovery-")
        val path = retained.resolve("saves.sqlite")
        val original = sampleSave()
        val backup = SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.save(original)
            assertEquals("wal", queryTestText(path, "PRAGMA journal_mode"))
            storage.backup()
        }
        assertEquals(backup.sha256, fileHash(backup.path))
        SqliteCampaignStorageAdapter(path, retained.resolve("reopen-backups")).use { storage ->
            assertEquals(original, storage.load(original.campaignId))
        }
        DriverManager.getConnection("jdbc:sqlite:${backup.path.toUri()}?mode=ro&immutable=1").use { connection ->
            assertEquals(original, loadSave(connection, original.campaignId))
        }
    }

    @Test
    fun `SaveMigration preserves backup and audits the committed change`() {
        val retained = Files.createTempDirectory("aetherion-save-migration-")
        val path = retained.resolve("saves.sqlite")
        val original = sampleSave()
        SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.save(original)
            val receipt = storage.migrateSave(original.campaignId, listOf(UpgradeOneToTwo()))
            val upgraded = original.copy(
                saveSchemaVersion = 2,
                payload = "{\"pendingRoll\":true,\"rollIndex\":7,\"v2\":true}",
            )
            assertEquals(upgraded, storage.load(original.campaignId))
            assertEquals(receipt.sha256, fileHash(receipt.path))
            DriverManager.getConnection("jdbc:sqlite:${receipt.path.toUri()}?mode=ro&immutable=1").use {
                assertEquals(original, loadSave(it, original.campaignId))
            }
            assertEquals("1", queryTestText(path, "SELECT count(*) FROM save_migration_audit"))
            assertThrows(StorageFailure.Integrity::class.java) {
                storage.migrateSave(original.campaignId, listOf(UpgradeOneToTwo()))
            }
        }
    }

    @Test
    fun `database triggers refuse direct pin delete and update`() {
        val retained = Files.createTempDirectory("aetherion-pin-guard-")
        val path = retained.resolve("saves.sqlite")
        SqliteCampaignStorageAdapter(path, retained.resolve("backups")).use { storage ->
            storage.save(sampleSave())
            DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
                assertPinGuards(connection)
            }
            assertEquals(sampleSave(), storage.load(sampleSave().campaignId))
        }
    }

    @Test
    fun `native SQLite engine identity is read from the loaded runtime`() {
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            val version = queryTestText(connection, "SELECT sqlite_version()").split('.').map(String::toInt)
            assertTrue(version[0] > 3 || version[0] == 3 && (version[1] > 51 || version[1] == 51 && version[2] >= 3))
        }
    }
}

private class UpgradeOneToTwo : SaveMigration {
    override val fromVersion = 1
    override val toVersion = 2

    override fun migrate(save: CampaignSave): CampaignSave = save.copy(
        saveSchemaVersion = toVersion,
        payload = "{\"pendingRoll\":true,\"rollIndex\":7,\"v2\":true}",
    )
}

private fun assertPinGuards(connection: Connection) {
    connection.createStatement().use { query ->
        assertThrows(SQLException::class.java) { query.executeUpdate("DELETE FROM campaign_catalog_pins") }
        assertThrows(SQLException::class.java) {
            query.executeUpdate("UPDATE campaign_catalog_pins SET registry_sha256 = catalog_snapshot_sha256")
        }
    }
}
