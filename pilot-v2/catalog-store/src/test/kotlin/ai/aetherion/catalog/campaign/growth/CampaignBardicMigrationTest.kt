package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class CampaignBardicMigrationTest {
    private val grant = historyEvent(2, "BARDIC_INSPIRATION")
        .copy(input = """{"target":"p2","perceivableAndWithin60Feet":true}""")
    private val decision = historyEvent(3, "BARDIC_DECISION").copy(input = """{"use":false}""")

    @Test
    fun previousHistoryRemainsReadableUntilFirstWriteAndBothCommandsPersist() {
        val path = Files.createTempDirectory("campaign-bardic-v15-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val save = createGrowthPredecessor(path, 15)
        val before = fileHash(path)
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(before, fileHash(path))
            assertFalse(Files.exists(backups))
            storage.transaction {
                it.save(save.copy(stateVersion = 2), 1)
                it.appendEvent(save.campaignId, grant)
            }
            storage.transaction {
                it.save(save.copy(stateVersion = 3), 2)
                it.appendEvent(save.campaignId, decision)
            }
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
        val backup = Files.list(backups).use { it.toList().single() }
        DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use {
            assertEquals("15", queryTestText(it, GROWTH_VERSION_SQL))
            assertEquals(save, loadSave(it, save.campaignId))
        }
        SqliteCampaignStorageAdapter(path, backups).use {
            assertEquals(listOf(historyEvent(1, "CREATE"), grant, decision), it.history(save.campaignId, -1, 3))
        }
    }

    @Test
    fun malformedInputsRollBackSnapshotAndEvent() {
        val path = Files.createTempDirectory("campaign-bardic-input-").resolve("save.sqlite")
        val save = createGrowthPredecessor(path, 15)
        val invalid = listOf(
            grant.copy(input = """{"target":"p2","perceivableAndWithin60Feet":false}"""),
            grant.copy(input = """{"target":"resident:opening","perceivableAndWithin60Feet":true}"""),
            grant.copy(input = """{"target":"p2","perceivableAndWithin60Feet":1}"""),
            grant.copy(input = """{"target":"p2","perceivableAndWithin60Feet":true,"sides":12}"""),
            decision.copy(revision = 2, input = """{"use":1}"""),
            decision.copy(revision = 2, input = """{"use":null}"""),
            decision.copy(revision = 2, input = """{"use":true,"face":6}"""),
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            invalid.forEach { event ->
                assertThrows(StorageFailure.Unavailable::class.java) {
                    storage.transaction {
                        it.save(save.copy(stateVersion = 2), 1)
                        it.appendEvent(save.campaignId, event)
                    }
                }
                assertEquals(save, storage.load(save.campaignId))
                assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(save.campaignId, -1, 2))
            }
        }
    }
}
