package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class SchemaUpgradeTest {
    @Test
    fun `real persisted V1 save upgrades its database with an independently readable V1 backup`() {
        val retained = Files.createTempDirectory("aetherion-schema-upgrade-")
        val path = retained.resolve("v1.sqlite")
        val url = "jdbc:sqlite:${path.toUri()}"
        Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
            .target("1").cleanDisabled(true).load().migrate()
        DriverManager.getConnection(url).use { writeSave(it, sampleSave(), null) }
        val backups = retained.resolve("backups")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(sampleSave(), storage.load(sampleSave().campaignId))
            storage.save(sampleSave().copy(stateVersion = 1), 0)
        }
        val backup = Files.list(backups).use { it.toList().single() }
        assertVersionOneBackup(backup)
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    }

    @Test
    fun `failed SaveMigration leaves original row and a protected backup`() {
        val retained = Files.createTempDirectory("aetherion-migration-failure-")
        val backups = retained.resolve("backups")
        SqliteCampaignStorageAdapter(retained.resolve("saves.sqlite"), backups).use { storage ->
            storage.save(sampleSave())
            assertThrows(StorageFailure.Integrity::class.java) {
                storage.migrateSave(sampleSave().campaignId, listOf(InvalidMigration()))
            }
            assertEquals(sampleSave(), storage.load(sampleSave().campaignId))
            assertEquals(1L, Files.list(backups).use { it.count() })
        }
    }
}

private fun assertVersionOneBackup(backup: Path) {
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
        assertEquals(sampleSave(), loadSave(connection, sampleSave().campaignId))
        assertEquals("1", queryTestText(connection, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    }
}

private class InvalidMigration : SaveMigration {
    override val fromVersion = 1
    override val toVersion = 2

    override fun migrate(save: CampaignSave): CampaignSave = save.copy(saveSchemaVersion = 2, stateVersion = 99)
}
