package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.SQLException

class CampaignSessionBoundaryTest {
    @Test
    fun `only committed continuation starts another evening in the same game`() {
        val path = Files.createTempDirectory("aetherion-session-boundary-").resolve("save.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction { tx ->
                tx.save(save)
                tx.appendEvent(save.campaignId, historyEvent(1, "CREATE"))
            }
            listOf("SPEAK", "CONTINUE", "SPEAK", "CONTINUE").forEachIndexed { index, verb ->
                val revision = index + 2L
                storage.transaction { tx ->
                    tx.save(save.copy(stateVersion = revision), revision - 1)
                    tx.appendEvent(save.campaignId, historyEvent(revision, verb))
                }
            }
        }
        assertEquals("1,1,3,3,5", queryTestText(path, sessionStartRevisions))
        assertEquals("1:2,3:4,5:5", queryTestText(path, sessionLifetimes))
        assertEquals("1", queryTestText(path, "SELECT count(DISTINCT game_id) FROM campaign_event_trail"))
        assertEquals("3", queryTestText(path, "SELECT count(DISTINCT session_id) FROM campaign_event_trail"))
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            assertEquals(save.copy(stateVersion = 5), storage.load(save.campaignId))
            assertEquals(5, storage.history(save.campaignId, -1, 5).size)
        }
        assertEquals(before, fileHash(path))
        assertEquals("1,1,3,3,5", queryTestText(path, sessionStartRevisions))
    }

    @Test
    fun `failed append and replay cannot leave a new session after reopening`() {
        val path = Files.createTempDirectory("aetherion-session-rollback-").resolve("save.sqlite")
        val save = sampleSave().copy(stateVersion = 1)
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            storage.transaction { tx ->
                tx.save(save)
                tx.appendEvent(save.campaignId, historyEvent(1, "CREATE"))
            }
            assertThrows(IllegalStateException::class.java) {
                storage.transaction { tx ->
                    tx.save(save.copy(stateVersion = 2), 1)
                    tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
                    error("interrupted before commit")
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
            storage.transaction { tx ->
                tx.save(save.copy(stateVersion = 2), 1)
                tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
            }
            assertThrows(StorageFailure.Conflict::class.java) { storage.appendEvent(save.campaignId, historyEvent(2, "CONTINUE")) }
        }
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            assertEquals(save.copy(stateVersion = 2), storage.load(save.campaignId))
            assertThrows(StorageFailure.Conflict::class.java) { storage.appendEvent(save.campaignId, historyEvent(2, "CONTINUE")) }
        }
        assertEquals("1,2", queryTestText(path, sessionStartRevisions))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `same operation in two games creates independent sessions without cross game attachment`() {
        val path = Files.createTempDirectory("aetherion-session-isolation-").resolve("save.sqlite")
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            listOf("left", "right").forEach { name ->
                val save = sampleSave(name).copy(stateVersion = 1)
                storage.transaction { tx ->
                    tx.save(save)
                    tx.appendEvent(save.campaignId, historyEvent(1, "CREATE"))
                    tx.save(save.copy(stateVersion = 2), 1)
                    tx.appendEvent(save.campaignId, historyEvent(2, "CONTINUE"))
                }
            }
            val left = sampleSave("left").copy(stateVersion = 3)
            storage.transaction { tx ->
                tx.save(left, 2)
                tx.appendEvent(left.campaignId, historyEvent(3, "SPEAK"))
            }
            assertNotEquals(storage.gameId(CampaignId("left")), storage.gameId(CampaignId("right")))
        }
        assertEquals("4", queryTestText(path, "SELECT count(DISTINCT session_id) FROM campaign_event_trail"))
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_events WHERE operation='operation-2'"))
        assertSessionOriginProtected(path)
    }
}

private val sessionStartRevisions = "SELECT group_concat(start_revision) FROM (SELECT s.start_revision " +
    "FROM campaign_event_trail e JOIN campaign_sessions s USING(session_pk) ORDER BY e.revision)"
private val sessionLifetimes = "SELECT group_concat(first_revision || ':' || latest_revision) FROM " +
    "(SELECT first_revision,latest_revision FROM campaign_session_lifetimes ORDER BY first_revision)"

private fun assertSessionOriginProtected(path: Path) {
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.configureSafety()
        listOf("left", "right").forEach { campaign ->
            val failure = assertThrows(SQLException::class.java) {
                connection.prepareStatement(
                    "INSERT INTO campaign_sessions(game_pk,start_revision) SELECT game_pk,3 FROM campaign_identity WHERE campaign_id=?",
                ).use {
                    it.setString(1, campaign)
                    it.executeUpdate()
                }
            }
            assertTrue(failure.message.orEmpty().contains("session must start"))
        }
        assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
    }
}
