package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class DatabaseWeaponFactsTest {
    @Test
    fun `valid changed weapon fact is read from pinned SQLite bytes`() {
        val path = changedCatalog("UPDATE mech_equipment SET range_normal_ft = 30 WHERE entity_id = 'weapon:blowgun'")
        SqliteCatalogAdapter(path, fileHash(path)).use { catalog ->
            val facts = requireNotNull(catalog.findRecord(BlueprintId("weapon:blowgun"))?.facts?.equipment?.weapon)
            assertEquals(30, facts.normalRange?.value)
        }
    }

    @Test
    fun `invalid property types unknown and duplicate tags fail closed at real JDBC boundary`() {
        listOf("[1]", "[null]", "[{}]", "[\"unknown\"]", "[\"light\",\"light\"]").forEach { value ->
            val path = changedCatalog("UPDATE mech_equipment SET properties_json = '$value' WHERE entity_id = 'weapon:blowgun'")
            assertThrows(StorageFailure.Integrity::class.java) { SqliteCatalogAdapter(path, fileHash(path)) }
        }
    }

    @Test
    fun `invalid damage and mismatched facet fail closed at real JDBC boundary`() {
        listOf("damage_dice = '2d1', fixed_damage = NULL", "damage_type = 'slashing'", "range_long_ft = 1").forEach { clause ->
            val path = changedCatalog("UPDATE mech_equipment SET $clause WHERE entity_id = 'weapon:blowgun'")
            assertThrows(StorageFailure.Integrity::class.java) { SqliteCatalogAdapter(path, fileHash(path)) }
        }
    }
}

private fun changedCatalog(sql: String): Path {
    val path = Files.createTempDirectory("aetherion-weapon-db-").resolve("catalog.sqlite")
    Files.copy(referenceCatalogPath(), path)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.createStatement().use { it.executeUpdate(sql) }
    }
    return path
}
