package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class CampaignHandsMigrationTest {
    private val input = """{"target":"p2","points":1,"cleanse":false}"""
    private val hands = historyEvent(2, "LAY_ON_HANDS").copy(input = input)

    @Test
    fun previousSchemaIsReadOnlyUntilFirstCommandAndRetainsIdentityAndHistory() {
        val path = Files.createTempDirectory("campaign-hands-v14-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 14)
        val before = fileHash(path)
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 1))
            assertFalse(Files.exists(backups))
            assertEquals(before, fileHash(path))
            storage.transaction {
                it.save(save.copy(stateVersion = 2, payload = "accepted care"), 1)
                it.appendEvent(save.campaignId, hands)
            }
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
        val backup = Files.list(backups).use { it.toList().single() }
        DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
            assertEquals("14", queryTestText(it, GROWTH_VERSION_SQL))
            assertEquals(save, loadSave(it, save.campaignId))
        }
        SqliteCampaignStorageAdapter(path, backups).use {
            assertEquals(listOf(historyEvent(1, "CREATE"), hands), it.history(save.campaignId, -1, 2))
        }
    }

    @Test
    fun invalidAllocationsRollBackBothSnapshotAndHistoryBeforeValidRetry() {
        val path = Files.createTempDirectory("campaign-hands-rollback-").resolve("save.sqlite")
        val save = createGrowthPredecessor(path, 14)
        val invalid = listOf(
            input.replace("p2", "other"),
            input.replace("1", "-1"),
            input.replace("1", "1.0"),
            input.replace("1", "0"),
            input.replace("false", "1"),
            input.replace("1", "96").replace("false", "true"),
            input.replace("false", "null"),
            input.replace("}", ""","spent":0}"""),
            input.replace("}", ""","points":2}"""),
            """{"target":"p2","points":1}""",
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            invalid.forEach { malformed ->
                assertThrows(StorageFailure.Unavailable::class.java) {
                    storage.transaction {
                        it.save(save.copy(stateVersion = 2), 1)
                        it.appendEvent(save.campaignId, hands.copy(input = malformed))
                    }
                }
                assertEquals(save, storage.load(save.campaignId))
                assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
            }
            storage.transaction {
                it.save(save.copy(stateVersion = 2), 1)
                it.appendEvent(save.campaignId, hands.copy(input = input.replace("1", "0").replace("false", "true")))
            }
            assertEquals(2, storage.history(save.campaignId, -1, 2).size)
        }
    }
}
