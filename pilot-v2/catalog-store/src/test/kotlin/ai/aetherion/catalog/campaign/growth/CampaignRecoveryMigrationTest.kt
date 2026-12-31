package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

/** V18 remains readable. Only a validated empty wait command may advance the event stream. */
class CampaignRecoveryMigrationTest {
    @Test
    fun recoveryRejectsForgedFieldsAndRetainsTheUnmodifiedPredecessor() {
        val path = Files.createTempDirectory("recovery-input-").resolve("save.sqlite")
        val backups = path.resolveSibling("backups")
        val original = createGrowthPredecessor(path, 18)
        val before = fileHash(path)
        val wait = historyEvent(2, "WAIT_FOR_RECOVERY").copy(input = "{}")
        SqliteCampaignStorageAdapter(path, backups).use { storage ->
            assertEquals(original, storage.load(original.campaignId))
            assertEquals(before, fileHash(path))
            fun append(input: String) = storage.transaction {
                it.save(original.copy(stateVersion = 2), 1)
                it.appendEvent(original.campaignId, wait.copy(input = input))
            }
            for (input in listOf("null", "[]", "{", "{}\u0000x", """{"minutes":1}""", """{"hp":10}""", """{"seat":"p1"}""")) {
                assertThrows(StorageFailure.Unavailable::class.java) { append(input) }
                assertEquals(original, storage.load(original.campaignId))
                assertEquals(emptyList<Any>(), storage.history(original.campaignId, 1, 2))
            }
            append(wait.input)
            assertEquals(listOf(wait), storage.history(original.campaignId, 1, 2))
        }
        assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
        assertEquals("18", queryTestText(Files.list(backups).use { it.toList().single() }, GROWTH_VERSION_SQL))
    }
}
