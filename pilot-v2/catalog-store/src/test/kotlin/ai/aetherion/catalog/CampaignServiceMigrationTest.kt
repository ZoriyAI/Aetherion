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

class CampaignServiceMigrationTest {
    @Test
    fun `IMPORT rejects contact or hire preceding its required source image atomically`() = withServiceCampaign { path, storage ->
        val save = sampleSave("invalid-import").copy(stateVersion = 12)
        val invalid = listOf(
            listOf(serviceContact()) + journeyObjects(),
            journeyObjects() + serviceHire() + serviceContact(),
        )
        invalid.forEach { objects ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction {
                    it.save(save)
                    it.appendEvent(save.campaignId, serviceEvent(12, "IMPORT", objects))
                }
            }
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_identity WHERE campaign_id='invalid-import'"))
    }

    @Test
    fun `V1 through V10 remain byte identical on reads and get V14 only with first write and retained predecessor backup`() {
        (1..10).forEach { version ->
            val path = Files.createTempDirectory(serviceTestRoot(), "legacy-v$version-").resolve("save.sqlite")
            val backupDirectory = path.resolveSibling("backups")
            val save = createServiceLegacy(path, version)
            val before = fileHash(path)
            SqliteCampaignStorageAdapter(path, backupDirectory).use { storage ->
                assertEquals(save, storage.load(save.campaignId))
                assertEquals(if (version < 3) 0 else 1, storage.history(save.campaignId, -1, 1).size)
                storage.transaction { assertEquals(save, it.load(save.campaignId)) }
            }
            assertEquals(before, fileHash(path))
            assertFalse(Files.exists(backupDirectory))
            assertEquals(version.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
            upgradeServiceLegacy(path, backupDirectory, save, version)
            assertServiceLegacyUpgrade(path, backupDirectory, version)
        }
    }

    @Test
    fun `IMPORT accepts historical operation and earlier same event client witness and contact`() = withServiceCampaign { path, storage ->
        val save = sampleSave("imported-services").copy(stateVersion = 12)
        val contact = serviceContact(client = "hero:p4")
        val hire = serviceHire()
        storage.transaction {
            it.save(save)
            it.appendEvent(
                save.campaignId,
                serviceEvent(
                    12,
                    "IMPORT",
                    journeyObjects() + journeyHero().copy(key = "hero:p4") + contact + hire,
                ),
            )
        }
        assertEquals("hero:p4:200:120", queryTestText(path, "SELECT client_key||':'||price_cp||':'||minute FROM campaign_hire_trail"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }
}

private fun createServiceLegacy(path: Path, version: Int): CampaignSave {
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

private fun upgradeServiceLegacy(path: Path, backups: Path, save: CampaignSave, version: Int) {
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            if (version < 3) it.appendEvent(save.campaignId, historyEvent(1, "IMPORT", objects = journeyObjects()))
            it.save(save.copy(stateVersion = 2), 1)
            it.appendEvent(save.campaignId, serviceEvent(2, "SPEAK", listOf(serviceContact())))
        }
    }
}

private fun assertServiceLegacyUpgrade(path: Path, backups: Path, version: Int) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_service_contacts"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_hires"))
    assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_events"))
    assertEquals("5", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    assertEquals("5", queryTestText(path, "SELECT count(*) FROM campaign_object_versions"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals(
        if (version <
            10
        ) {
            "0"
        } else {
            "1"
        },
        queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_service_contacts'"),
    )
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_work_orders'"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_results"))
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
}
