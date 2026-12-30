package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

class CampaignSecondWindMigrationTest {
    @Test
    fun `V13 reads keep original bytes and first command write preserves readable backup and identities`() {
        val path = Files.createTempDirectory("aetherion-wind-v13-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 13)
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        val session = queryTestText(path, "SELECT session_id FROM campaign_sessions")
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(game, storage.gameId(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 1))
            storage.transaction {
                assertEquals(save, it.load(save.campaignId))
                assertEquals(listOf(historyEvent(1, "CREATE")), it.history(save.campaignId, -1, 1))
            }
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("13", queryTestText(path, GROWTH_VERSION_SQL))
        appendSecondWindAndMind(path, backups, save)
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(session, queryTestText(path, "SELECT session_id FROM campaign_sessions"))
        assertSecondWindUpgrade(path, backups, save)
    }

    @Test
    fun `invalid new command rolls back snapshot and history and valid retry persists once`() {
        val path = Files.createTempDirectory("aetherion-wind-rollback-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 13)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            listOf("SECOND_WIND", "TACTICAL_MIND").forEach { verb ->
                assertThrows(StorageFailure.Unavailable::class.java) {
                    storage.transaction {
                        it.save(save.copy(stateVersion = 2, payload = "uncommitted"), 1)
                        it.appendEvent(save.campaignId, historyEvent(2, verb).copy(input = "[]"))
                    }
                }
                assertEquals(save, storage.load(save.campaignId))
                assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
            }
        }
        appendSecondWindAndMind(path, backups, save)
        assertSecondWindUpgrade(path, backups, save)
    }
}
