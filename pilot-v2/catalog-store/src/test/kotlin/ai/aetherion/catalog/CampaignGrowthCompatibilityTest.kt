package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import java.nio.file.Files

class CampaignGrowthCompatibilityTest {
    @Test
    fun `every V1 through V12 predecessor remains unchanged on read and migrates only on first write`() {
        (1..12).forEach { version -> assertGrowthCompatibility(version) }
    }
}

private fun assertGrowthCompatibility(version: Int) {
    val path = Files.createTempDirectory("aetherion-growth-v$version-").resolve("save.sqlite")
    val backups = path.resolveSibling("backups")
    val save = createGrowthPredecessor(path, version)
    val before = fileHash(path)
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(save, storage.load(save.campaignId), "V$version load")
        val history = if (version >= 3) listOf(historyEvent(1, "CREATE")) else emptyList()
        assertEquals(history, storage.history(save.campaignId, -1, 1), "V$version history")
        storage.gameId(save.campaignId)
        storage.transaction { assertEquals(save, it.load(save.campaignId), "V$version transaction") }
    }
    assertEquals(before, fileHash(path), "V$version read-only bytes")
    assertFalse(Files.exists(backups), "V$version read must not create backup")
    assertEquals(version.toString(), queryTestText(path, GROWTH_VERSION_SQL))
    SqliteCampaignStorageAdapter(path, backups).use { storage -> storage.save(save.copy(stateVersion = 2), 1) }
    assertGrowthPredecessorBackup(path, backups, save, version)
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_event_trail WHERE verb='GROWTH'"))
    SqliteCampaignStorageAdapter(path, backups).use { storage -> assertEquals(2L, storage.load(save.campaignId)?.stateVersion) }
    assertEquals(1L, Files.list(backups).use { it.count() })
}
