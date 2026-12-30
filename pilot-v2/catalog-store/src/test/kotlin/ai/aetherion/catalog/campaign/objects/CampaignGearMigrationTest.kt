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

class CampaignGearMigrationTest {
    @Test
    fun `V1 through V5 reads preserve bytes and first GEAR write backs up original schema`() {
        (1..5).forEach(::assertGearLegacyVersion)
    }

    @Test
    fun `invalid legacy ownership aborts V5 migration and preserves V4 and its backup`() {
        val path = Files.createTempDirectory("aetherion-gear-bad-v4-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGearLegacySave(path, 4, "{\"owner\":\"hero:absent\"}")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertThrows(StorageFailure.Integrity::class.java) { storage.save(save.copy(stateVersion = 2), 1) }
        }
        assertEquals("4", queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history WHERE success=1"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM sqlite_master WHERE name='campaign_weapon_states'"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_verbs WHERE verb='GEAR'"))
        val backup = Files.list(backups).use { it.toList().single() }
        assertEquals("4", queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    }
}

private fun assertGearLegacyVersion(version: Int) {
    val path = Files.createTempDirectory("aetherion-gear-v$version-").resolve("save.sqlite")
    val backups = path.resolveSibling("backups")
    val save = createGearLegacySave(path, version)
    val before = fileHash(path)
    val history = SqliteCampaignStorageAdapter(path, backups).use {
        assertEquals(save, it.load(save.campaignId))
        it.history(save.campaignId, -1, 1)
    }
    assertEquals(before, fileHash(path))
    assertFalse(Files.exists(backups))
    SqliteCampaignStorageAdapter(path, backups).use { appendGearUpgrade(it, save, version) }
    assertGearUpgrade(path, backups, version, save)
    if (version >= 3) {
        SqliteCampaignStorageAdapter(path, backups).use { assertEquals(history, it.history(save.campaignId, -1, 1)) }
    }
}

private fun appendGearUpgrade(storage: ai.aetherion.domain.CampaignStoragePort, save: CampaignSave, version: Int) {
    storage.transaction {
        if (version < 3) {
            it.appendEvent(save.campaignId, historyEvent(1, "IMPORT", objects = gearHeroes() + gearWeapon()))
        }
        it.save(save.copy(stateVersion = 2), 1)
        it.appendEvent(
            save.campaignId,
            historyEvent(2, "GEAR", objects = listOf(gearWeapon().copy(state = gearImage("hero:p2", false)))),
        )
    }
}

private fun createGearLegacySave(path: Path, version: Int, image: String = gearWeapon().state!!): CampaignSave {
    val url = "jdbc:sqlite:${path.toUri()}"
    Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection(url).use {
        it.configureSafety()
        it.autoCommit = false
        writeSave(it, save, null)
        if (version >= 3) {
            appendCampaignEvent(
                it,
                save.campaignId,
                historyEvent(1, "CREATE", objects = gearHeroes() + gearWeapon().copy(state = image)),
            )
        }
        it.commit()
    }
    return save
}

private fun assertGearUpgrade(path: Path, backups: Path, version: Int, save: CampaignSave) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals(
        "1:hero:p1:1,2:hero:p2:0",
        queryTestText(
            path,
            "SELECT group_concat(image) FROM (SELECT revision || ':' || owner_key || ':' || held AS image " +
                "FROM campaign_weapon_ownership_trail ORDER BY revision)",
        ),
    )
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
        assertEquals(save, loadSave(it, save.campaignId))
    }
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
}
