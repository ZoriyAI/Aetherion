package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignPurchaseMigrationTest {
    @Test
    fun `V1 through V6 read without changes and first purchase backs up original schema`() {
        (1..6).forEach(::assertPurchaseUpgrade)
    }
}

private fun assertPurchaseUpgrade(version: Int) {
    val path = Files.createTempDirectory("aetherion-purchase-v$version-").resolve("save.sqlite")
    val backups = path.resolveSibling("backups")
    val save = createPurchaseLegacySave(path, version)
    val before = fileHash(path)
    SqliteCampaignStorageAdapter(path, backups).use {
        assertEquals(save, it.load(save.campaignId))
        it.history(save.campaignId, -1, 1)
        it.transaction { tx -> assertEquals(save, tx.load(save.campaignId)) }
    }
    assertEquals(before, fileHash(path))
    assertFalse(Files.exists(backups))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM sqlite_master WHERE name='campaign_weapon_purchases'"))
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            if (version < 3) it.appendEvent(save.campaignId, historyEvent(1, "IMPORT", objects = purchaseLegacyObjects()))
            it.save(save.copy(stateVersion = 2), 1)
            it.appendEvent(save.campaignId, historyEvent(2, "CONFIRM", objects = listOf(purchasedWeapon())))
        }
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_purchase_trail"))
        assertEquals("2", queryTestText(path, "SELECT revision FROM campaign_purchase_trail"))
    }
    assertPurchaseBackup(path, backups, version, save)
}

private fun createPurchaseLegacySave(path: Path, version: Int): CampaignSave {
    val url = "jdbc:sqlite:${path.toUri()}"
    Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection(url).use {
        it.configureSafety()
        it.autoCommit = false
        writeSave(it, save, null)
        if (version >= 3) appendCampaignEvent(it, save.campaignId, historyEvent(1, "CREATE", objects = purchaseLegacyObjects()))
        it.commit()
    }
    return save
}

private fun purchaseLegacyObjects() = gearHeroes() + purchaseResidents() + gearWeapon()

private fun assertPurchaseBackup(path: Path, backups: Path, version: Int, save: CampaignSave) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_weapon_purchases'"))
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
        assertEquals(save, loadSave(it, save.campaignId))
    }
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
}
