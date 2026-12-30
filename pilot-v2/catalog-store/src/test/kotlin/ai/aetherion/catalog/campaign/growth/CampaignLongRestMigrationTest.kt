package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class CampaignLongRestMigrationTest {
    private val restVerbs = "SELECT count(*) FROM campaign_verbs WHERE verb IN ('REST_STEP','REST_RESUME','REST_STOP')"
    private val created = historyEvent(1, "CREATE")
    private val step = historyEvent(2, "REST_STEP").copy(input = """{"activity":"SLEEP"}""")

    @Test
    fun failedBackupLeavesV16ReadableAndFirstOrdinaryMoveCanBeRetried() {
        val path = Files.createTempDirectory("aetherion-backup-v16-").resolve("save.sqlite")
        val blocked = Files.createFile(path.resolveSibling("blocked"))
        val original = createGrowthPredecessor(path, 16)
        val before = fileHash(path)
        val next = original.copy(stateVersion = 2)
        val move = historyEvent(2, "SPEAK")
        SqliteCampaignStorageAdapter(path, blocked).use { storage ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                storage.transaction {
                    it.save(next, 1)
                    it.appendEvent(original.campaignId, move)
                }
            }
            assertEquals(original, storage.load(original.campaignId))
            assertEquals(listOf(historyEvent(1, "CREATE")), storage.history(original.campaignId, -1, 2))
        }
        assertEquals(before, fileHash(path))
        assertEquals("16", queryTestText(path, GROWTH_VERSION_SQL))
        val backups = path.resolveSibling("backups")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction {
                it.save(next, 1)
                it.appendEvent(original.campaignId, move)
            }
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("16", queryTestText(Files.list(backups).use { it.toList().single() }, GROWTH_VERSION_SQL))
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(next, storage.load(original.campaignId))
            assertEquals(listOf(move), storage.history(original.campaignId, 1, 2))
        }
    }

    @Test
    fun `V16 read only reopen retains bytes and first rest step upgrades with readable predecessor backup`() {
        val path = Files.createTempDirectory("aetherion-rest-v16-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val original = createGrowthPredecessor(path, 16)
        val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
        val session = queryTestText(path, "SELECT session_id FROM campaign_sessions")
        assertReadOnly(path, backups, original, game)
        val advanced = original.copy(stateVersion = 2)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction {
                it.save(advanced, 1)
                it.appendEvent(original.campaignId, step)
            }
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("3", queryTestText(path, restVerbs))
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(session, queryTestText(path, "SELECT session_id FROM campaign_sessions"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
        val backup = Files.list(backups).use { it.toList().single() }
        assertBackup(backup, original, game, session)
        assertReopened(path, backups, advanced)
        assertEquals(listOf(backup), Files.list(backups).use { it.toList() })
    }

    private fun assertReadOnly(path: Path, backups: Path, original: CampaignSave, game: String) {
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(original, storage.load(original.campaignId))
            assertEquals(game, storage.gameId(original.campaignId))
            assertEquals(listOf(created), storage.history(original.campaignId, -1, 1))
            storage.transaction {
                assertEquals(original, it.load(original.campaignId))
                assertEquals(listOf(created), it.history(original.campaignId, -1, 1))
            }
        }
        assertEquals(before, fileHash(path), "Opening and reading V16 must not migrate or rewrite it")
        assertFalse(Files.exists(backups))
        assertEquals("16", queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("0", queryTestText(path, restVerbs))
    }

    private fun assertBackup(backup: Path, original: CampaignSave, game: String, session: String) {
        val backupBefore = fileHash(backup)
        DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
            assertEquals("16", queryTestText(connection, GROWTH_VERSION_SQL))
            assertEquals("0", queryTestText(connection, restVerbs))
            assertEquals(original, loadSave(connection, original.campaignId))
            assertEquals(listOf(created), readCampaignHistory(connection, original.campaignId, -1, 2))
            assertEquals(game, queryTestText(connection, "SELECT game_id FROM campaign_identity"))
            assertEquals(session, queryTestText(connection, "SELECT session_id FROM campaign_sessions"))
            assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
            assertEquals("ok", queryTestText(connection, "PRAGMA integrity_check"))
        }
        assertEquals(backupBefore, fileHash(backup))
    }

    private fun assertReopened(path: Path, backups: Path, advanced: CampaignSave) {
        val upgradedBefore = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(advanced, storage.load(advanced.campaignId))
            assertEquals(listOf(created, step), storage.history(advanced.campaignId, -1, 2))
            assertEquals(listOf(step), storage.history(advanced.campaignId, 1, 2))
            storage.transaction {
                assertEquals(listOf(created, step), it.history(advanced.campaignId, -1, 2))
            }
        }
        assertEquals(upgradedBefore, fileHash(path), "Replaying stored events must remain read only")
    }
}
