package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignPlaceReportMigrationTest {
    @Test
    fun `V1 through V8 stay byte identical on reads and upgrade only on first write with retained backup`() {
        (1..8).forEach { version ->
            val path = Files.createTempDirectory(reportTestRoot(), "legacy-v$version-").resolve("save.sqlite")
            val backupDirectory = path.resolveSibling("backups")
            val save = createReportLegacy(path, version)
            val before = fileHash(path)
            SqliteCampaignStorageAdapter(path, backupDirectory).use { storage ->
                assertEquals(save, storage.load(save.campaignId))
                storage.history(save.campaignId, -1, 1)
                storage.transaction { assertEquals(save, it.load(save.campaignId)) }
            }
            assertEquals(before, fileHash(path))
            assertFalse(Files.exists(backupDirectory))
            assertEquals(version.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
            upgradeReportLegacy(path, backupDirectory, save, version)
            assertReportLegacyUpgrade(path, backupDirectory, version)
        }
    }

    @Test
    fun `IMPORT keeps historical report operation keys and earlier same-event resident images`() = withReportCampaign { path, storage ->
        val save = sampleSave("imported").copy(stateVersion = 12)
        val report = placeReport().copy(key = "report:historic-visit")
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(12, "IMPORT", objects = journeyObjects() + report))
        }
        assertEquals(
            "report:historic-visit:resident:opening:place:origin:-60",
            queryTestText(
                path,
                "SELECT object_key||':'||witness_key||':'||place_key||':'||minute " +
                    "FROM campaign_place_report_trail WHERE campaign_id='imported'",
            ),
        )
    }
}

private fun createReportLegacy(path: Path, version: Int): CampaignSave {
    Flyway.configure().dataSource("jdbc:sqlite:${path.toUri()}", null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
        c.configureSafety()
        c.autoCommit = false
        writeSave(c, save, null)
        if (version >= 3) appendCampaignEvent(c, save.campaignId, historyEvent(1, "CREATE", objects = journeyObjects()))
        c.commit()
    }
    return save
}

private fun upgradeReportLegacy(path: Path, backups: Path, save: CampaignSave, version: Int) {
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            if (version < 3) it.appendEvent(save.campaignId, historyEvent(1, "IMPORT", objects = journeyObjects()))
            it.save(save.copy(stateVersion = 2), 1)
            it.appendEvent(save.campaignId, historyEvent(2, "SPEAK"))
        }
    }
}

private fun assertReportLegacyUpgrade(path: Path, backups: Path, version: Int) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_place_reports"))
    assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_events"))
    assertEquals("4", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    assertEquals("4", queryTestText(path, "SELECT count(*) FROM campaign_object_versions"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_place_reports'"))
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
}
