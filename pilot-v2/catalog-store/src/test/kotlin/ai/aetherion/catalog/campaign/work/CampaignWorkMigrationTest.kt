package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignWorkMigrationTest {
    @Test
    fun `V10 existing hire remains byte identical on read and first work retains independently readable predecessor`() {
        val root = Path.of(System.getProperty("aetherion.root")).resolve("../../duties/sql/db").toAbsolutePath().normalize()
        Files.createDirectories(root)
        val path = Files.createTempDirectory(root, "v10-hire-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createWorkPredecessor(path)
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(3, storage.history(save.campaignId, -1, 3).size)
            storage.transaction { assertEquals(save, it.load(save.campaignId)) }
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        SqliteCampaignStorageAdapter(path, backups).use { storage -> appendWork(storage, 4, listOf(workOrder())) }
        assertWorkPredecessorBackup(path, backups)
    }
}

private fun createWorkPredecessor(path: Path): CampaignSave {
    Flyway.configure().dataSource("jdbc:sqlite:${path.toUri()}", null, null).locations("classpath:db/migration")
        .target("10").cleanDisabled(true).load().migrate()
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
        c.configureSafety()
        c.autoCommit = false
        val objects = listOf(journeyObjects(), listOf(serviceContact()), listOf(serviceHire()))
        val verbs = listOf("CREATE", "SPEAK", "CONFIRM")
        objects.forEachIndexed { index, images ->
            val revision = index + 1L
            val save = sampleSave().copy(stateVersion = revision)
            writeSave(c, save, if (index == 0) null else revision - 1)
            appendCampaignEvent(c, save.campaignId, serviceEvent(revision, verbs[index], images))
        }
        c.commit()
    }
    return sampleSave().copy(stateVersion = 3)
}

private fun assertWorkPredecessorBackup(path: Path, backups: Path) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_results"))
    assertEquals("7", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    assertEquals("7", queryTestText(path, "SELECT count(*) FROM campaign_object_versions"))
    val backup = Files.list(backups).use { it.toList().single() }
    assertEquals("10", queryTestText(backup, "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"))
    assertEquals("1", queryTestText(backup, "SELECT count(*) FROM campaign_hires"))
    assertEquals("0", queryTestText(backup, "SELECT count(*) FROM sqlite_master WHERE name='campaign_work_orders'"))
    assertEquals("ok", queryTestText(backup, "PRAGMA integrity_check"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
}
