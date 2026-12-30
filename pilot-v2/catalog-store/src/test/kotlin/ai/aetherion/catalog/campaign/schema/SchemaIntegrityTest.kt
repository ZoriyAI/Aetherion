package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

class SchemaIntegrityTest {
    @Test
    fun `no pending migrations still verifies applied checksums without creating a backup`() {
        val retained = Files.createTempDirectory("pilot-schema-integrity-")
        val path = retained.resolve("campaigns.sqlite")
        val backups = Files.createDirectory(retained.resolve("backups"))
        SqliteCampaignStorageAdapter(path, backups).use { it.save(sampleSave()) }
        val count = Files.list(backups).use { it.count() }
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { db ->
            val statement = "UPDATE flyway_schema_history SET checksum = checksum + 1 WHERE version = '1'"
            assertEquals(1, db.createStatement().use { it.executeUpdate(statement) })
        }
        assertThrows(StorageFailure.Integrity::class.java) { SqliteCampaignStorageAdapter(path, backups).use { } }
        assertEquals(count, Files.list(backups).use { it.count() })
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_saves"))
    }
}
