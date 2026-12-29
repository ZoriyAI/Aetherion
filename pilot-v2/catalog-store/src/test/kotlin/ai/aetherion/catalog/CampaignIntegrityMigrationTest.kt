package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.ObjectVersion
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignIntegrityMigrationTest {
    @Test
    fun `V3 through V5 keep opaque history scalar CLOCK and unknown dates byte identical on reads`() {
        (3..5).forEach(::assertIntegrityUpgrade)
    }
}

private fun assertIntegrityUpgrade(version: Int) {
    val path = Files.createTempDirectory("aetherion-integrity-v$version-").resolve("save.sqlite")
    val backups = path.resolveSibling("backups")
    val original = createOpaqueLegacyHistory(path, version)
    val save = sampleSave().copy(stateVersion = 1)
    val bytes = fileHash(path)
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(save, storage.load(save.campaignId))
        assertEquals(listOf(original), storage.history(save.campaignId, -1, 1))
        storage.transaction { assertEquals(save, it.load(save.campaignId)) }
    }
    assertEquals(bytes, fileHash(path))
    assertFalse(Files.exists(backups))
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            it.save(save.copy(stateVersion = 2), 1)
            val clock = original.objects.first().copy(state = "{\"minute\":60}")
            it.appendEvent(save.campaignId, historyEvent(2, "SPEAK", objects = listOf(clock)))
        }
        assertEquals(listOf(original), storage.history(save.campaignId, -1, 1))
    }
    assertIntegrityBackup(path, backups, version, save)
}

private fun createOpaqueLegacyHistory(path: Path, version: Int): CampaignEvent {
    val url = "jdbc:sqlite:${path.toUri()}"
    Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    val images = listOf(
        ObjectVersion("clock", "CLOCK", null, null, "42"),
        ObjectVersion("hero", "HERO", null, null, "opaque hero image"),
        ObjectVersion("weapon", "WEAPON", null, null, "opaque weapon image"),
    )
    val event = historyEvent(1, "CREATE", objects = images).copy(input = "opaque input", delta = "opaque delta")
    DriverManager.getConnection(url).use { connection ->
        connection.configureSafety()
        connection.autoCommit = false
        writeSave(connection, save, null)
        connection.createStatement().use {
            it.executeUpdate("INSERT INTO campaign_identity(campaign_id,initial_revision) SELECT campaign_id,1 FROM campaign_saves")
            it.executeUpdate(
                "INSERT INTO campaign_events(game_pk,revision,operation,seat_pk,verb_pk,input,delta,created_at) " +
                    "SELECT game_pk,1,'operation-1',1,(SELECT verb_pk FROM campaign_verbs WHERE verb='CREATE')," +
                    "'opaque input','opaque delta','old unknown date Z' FROM campaign_identity",
            )
        }
        insertObjectVersions(connection, save.campaignId, event, emptySet())
        connection.commit()
    }
    return event
}

private fun assertIntegrityBackup(path: Path, backups: Path, version: Int, save: CampaignSave) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("old unknown date Z", queryTestText(path, "SELECT created_at FROM campaign_events WHERE revision=1"))
    assertEquals("42", queryTestText(path, "SELECT state FROM campaign_object_versions WHERE version_pk=1"))
    assertEquals("unknown", queryTestText(path, "SELECT coalesce(owner_key,'unknown') FROM campaign_weapon_ownership_trail"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals(version.toString(), queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("old unknown date Z", queryTestText(backup, "SELECT created_at FROM campaign_events"))
    assertEquals("opaque input", queryTestText(backup, "SELECT input FROM campaign_events"))
    assertEquals("42", queryTestText(backup, "SELECT state FROM campaign_object_versions WHERE version_pk=1"))
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
        assertEquals(save, loadSave(it, save.campaignId))
    }
}
