package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import java.nio.file.Files
import java.sql.DriverManager

internal class CampaignFontMigrationFixture {
    private val path = Files.createTempDirectory("campaign-font-v17-").resolve("save.sqlite")
    private val backups = path.resolveSibling("backups")
    private val original = createGrowthPredecessor(path, 17)
    private val next = original.copy(stateVersion = 2)
    private val game = queryTestText(path, "SELECT game_id FROM campaign_identity")
    private val session = queryTestText(path, "SELECT session_id FROM campaign_sessions")
    private val created = historyEvent(1, "CREATE")
    private val font = historyEvent(2, "FONT_OF_INSPIRATION").copy(input = """{"circle":1}""")
    private val verbSql = "SELECT count(*) FROM campaign_verbs WHERE verb='FONT_OF_INSPIRATION'"

    fun assertReadOnly() {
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
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(backups))
        assertEquals("17", queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("0", queryTestText(path, verbSql))
    }

    fun upgrade() {
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction {
                it.save(next, 1)
                it.appendEvent(original.campaignId, font)
            }
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("1", queryTestText(path, verbSql))
        assertEquals(game, queryTestText(path, "SELECT game_id FROM campaign_identity"))
        assertEquals(session, queryTestText(path, "SELECT session_id FROM campaign_sessions"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
    }

    fun assertBackupAndReopen() {
        val backup = Files.list(backups).use { it.toList().single() }
        val backupBefore = fileHash(backup)
        DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
            assertEquals("17", queryTestText(connection, GROWTH_VERSION_SQL))
            assertEquals("0", queryTestText(connection, verbSql))
            assertEquals(original, loadSave(connection, original.campaignId))
            assertEquals(listOf(created), readCampaignHistory(connection, original.campaignId, -1, 2))
            assertEquals(game, queryTestText(connection, "SELECT game_id FROM campaign_identity"))
            assertEquals(session, queryTestText(connection, "SELECT session_id FROM campaign_sessions"))
            assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
            assertEquals("ok", queryTestText(connection, "PRAGMA integrity_check"))
        }
        assertEquals(backupBefore, fileHash(backup))
        val upgraded = fileHash(path)
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(next, storage.load(original.campaignId))
            assertEquals(listOf(created, font), storage.history(original.campaignId, -1, 2))
            storage.transaction { assertEquals(listOf(font), it.history(original.campaignId, 1, 2)) }
        }
        assertEquals(upgraded, fileHash(path))
        assertEquals(listOf(backup), Files.list(backups).use { it.toList() })
    }
}
