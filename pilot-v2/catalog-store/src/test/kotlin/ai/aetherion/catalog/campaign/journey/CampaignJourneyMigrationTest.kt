package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignJourneyMigrationTest {
    @Test
    fun `V1 through V7 read without mutation and upgrade with backup on first write`() {
        (1..7).forEach { version ->
            val root = Path.of(System.getProperty("aetherion.root")).resolve("../../walk/db").toAbsolutePath().normalize()
            Files.createDirectories(root)
            val path = Files.createTempDirectory(root, "journey-v$version-").resolve("save.sqlite")
            val backupDirectory = path.resolveSibling("backups")
            val save = createJourneyLegacySave(path, version)
            val before = fileHash(path)
            SqliteCampaignStorageAdapter(path, backupDirectory).use { storage ->
                assertEquals(save, storage.load(save.campaignId))
                storage.history(save.campaignId, -1, 1)
                storage.transaction { assertEquals(save, it.load(save.campaignId)) }
            }
            assertEquals(before, fileHash(path))
            assertFalse(Files.exists(backupDirectory))
            assertEquals(version.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
            upgradeJourneySave(path, backupDirectory, version, save)
            assertJourneySchemaUpgrade(path, backupDirectory, version)
        }
    }

    @Test
    fun `IMPORT retains saved aid with earlier co-located images in the same event`() = withJourneyCampaign { path, storage ->
        val imported = sampleSave("imported").copy(stateVersion = 12)
        storage.transaction {
            it.save(imported)
            it.appendEvent(imported.campaignId, historyEvent(12, "IMPORT", objects = journeyObjects() + journeyRoute() + journeyAid()))
        }
        assertEquals("12", queryTestText(path, "SELECT revision FROM campaign_aid_trail WHERE campaign_id='imported'"))
    }
}

private fun createJourneyLegacySave(path: Path, version: Int): CampaignSave {
    Flyway.configure().dataSource("jdbc:sqlite:${path.toUri()}", null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
        c.configureSafety()
        c.autoCommit = false
        writeSave(c, save, null)
        if (version >= 3) appendCampaignEvent(c, save.campaignId, historyEvent(1, "CREATE", objects = gearHeroes()))
        c.commit()
    }
    return save
}

private fun upgradeJourneySave(path: Path, backupDirectory: Path, version: Int, save: CampaignSave) {
    SqliteCampaignStorageAdapter(path, backupDirectory).use { storage ->
        storage.transaction {
            if (version < 3) it.appendEvent(save.campaignId, historyEvent(1, "IMPORT", objects = gearHeroes()))
            it.save(save.copy(stateVersion = 2), 1)
            it.appendEvent(save.campaignId, historyEvent(2, "SPEAK", objects = emptyList()))
        }
    }
}

private fun assertJourneySchemaUpgrade(path: Path, backupDirectory: Path, version: Int) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    listOf("campaign_routes", "campaign_aids", "campaign_hero_places").forEach {
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM $it"))
    }
    val backup = Files.list(backupDirectory).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_routes'"))
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
}
