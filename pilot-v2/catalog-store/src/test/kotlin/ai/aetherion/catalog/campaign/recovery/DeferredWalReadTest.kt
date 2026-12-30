package ai.aetherion.catalog

import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class DeferredWalReadTest {
    @Test
    fun inspectionReadsTheLatestV5PagesWithoutCheckpointingTheOriginalFiles() = assertDeferredWalRead("5")

    @Test
    fun inspectionReadsTheLatestV6PagesWithoutCheckpointingTheOriginalFiles() = assertDeferredWalRead("6")

    @Test
    fun inspectionReadsTheLatestV12PagesWithoutCheckpointingTheOriginalFiles() = assertDeferredWalRead("12")

    @Test
    fun inspectionReadsTheLatestV13PagesWithoutCheckpointingTheOriginalFiles() = assertDeferredWalRead("13")
}

private fun assertDeferredWalRead(version: String) {
    val root = Files.createTempDirectory("deferred-wal-")
    val live = root.resolve("live.sqlite")
    val url = "jdbc:sqlite:${live.toUri()}"
    Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
        .target(version).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    val db = root.resolve("copy.sqlite")
    val wal = root.resolve("copy.sqlite-wal")
    DriverManager.getConnection(url).use { writer ->
        writer.createStatement().use { it.execute("PRAGMA journal_mode=WAL") }
        writeSave(writer, save, null)
        Files.copy(live, db)
        Files.copy(root.resolve("live.sqlite-wal"), wal)
    }
    assertTrue(Files.size(wal) > 0)
    val before = fileHash(db) to fileHash(wal)
    val backups = root.resolve("backups")
    SqliteCampaignStorageAdapter(db, backups).use { storage ->
        assertEquals(save, storage.load(save.campaignId))
    }
    assertEquals(before, fileHash(db) to fileHash(wal))
    assertFalse(Files.exists(backups))
}
