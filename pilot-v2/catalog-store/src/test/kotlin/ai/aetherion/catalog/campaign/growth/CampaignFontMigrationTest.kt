package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

class CampaignFontMigrationTest {
    private val created = historyEvent(1, "CREATE")
    private val font = historyEvent(2, "FONT_OF_INSPIRATION").copy(input = """{"circle":1}""")

    @Test
    fun `V17 reads retain bytes and first font write retains readable predecessor and identities`() {
        val fixture = CampaignFontMigrationFixture()
        fixture.assertReadOnly()
        fixture.upgrade()
        fixture.assertBackupAndReopen()
    }

    @Test
    fun `forged font inputs roll back snapshot and event and every slot circle can persist`() {
        val path = Files.createTempDirectory("campaign-font-input-").resolve("save.sqlite")
        val original = createGrowthPredecessor(path, 17)
        val invalid = listOf(
            "{}", "null", "[]", "1", "{", "{\"circle\":1}\u0000garbage",
            """{"circle":0}""", """{"circle":10}""", """{"circle":-1}""", """{"circle":1.0}""",
            """{"circle":"1"}""", """{"circle":true}""", """{"circle":null}""", """{"circle":{}}""",
            """{"circle":[]}""", """{"slot":1}""", """{"circle":1,"uses":99}""",
            """{"circle":1,"circle":2}""", """{"circle":9223372036854775808}""",
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
            invalid.forEach { input ->
                assertThrows(StorageFailure.Unavailable::class.java) {
                    storage.transaction {
                        it.save(original.copy(stateVersion = 2), 1)
                        it.appendEvent(original.campaignId, font.copy(input = input))
                    }
                }
                assertEquals(original, storage.load(original.campaignId))
                assertEquals(listOf(created), storage.history(original.campaignId, -1, 2))
            }
            for (circle in 1..9) {
                val revision = circle.toLong() + 1
                val event = historyEvent(revision, "FONT_OF_INSPIRATION").copy(input = """{"circle":$circle}""")
                storage.transaction {
                    it.save(original.copy(stateVersion = revision), revision - 1)
                    it.appendEvent(original.campaignId, event)
                }
                assertEquals(listOf(event), storage.history(original.campaignId, revision - 1, revision))
            }
        }
        assertEquals("9", queryTestText(path, "SELECT count(*) FROM campaign_event_trail WHERE verb='FONT_OF_INSPIRATION'"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `failed V17 backup preserves bytes and ordinary move retries with one predecessor backup`() {
        val path = Files.createTempDirectory("campaign-font-backup-").resolve("save.sqlite")
        val blocked = Files.createFile(path.resolveSibling("blocked"))
        val original = createGrowthPredecessor(path, 17)
        val before = fileHash(path)
        SqliteCampaignStorageAdapter(path, blocked).use { storage ->
            assertThrows(StorageFailure.Unavailable::class.java) { storage.save(original.copy(stateVersion = 2), 1) }
            assertEquals(original, storage.load(original.campaignId))
            assertEquals(listOf(created), storage.history(original.campaignId, -1, 2))
        }
        assertEquals(before, fileHash(path))
        assertEquals("17", queryTestText(path, GROWTH_VERSION_SQL))
        val backups = path.resolveSibling("backups")
        val move = historyEvent(2, "SPEAK")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            storage.transaction {
                it.save(original.copy(stateVersion = 2), 1)
                it.appendEvent(original.campaignId, move)
            }
            assertEquals(listOf(move), storage.history(original.campaignId, 1, 2))
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("17", queryTestText(Files.list(backups).use { it.toList().single() }, GROWTH_VERSION_SQL))
    }
}
