package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.Sha256
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.DriverManager
import java.util.HexFormat

internal class CampaignWeaponsSqliteTest {
    @Test
    fun changedReviewedDamageFailsClosedInRealSqlite() = changedWeaponCatalog(
        "UPDATE mech_equipment SET damage_dice = '1d8' WHERE entity_id = 'weapon:dagger'",
    ) { catalog ->
        assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(catalog) }
    }

    @Test
    fun changedProficiencyCategoryFailsClosedInRealSqlite() = changedWeaponCatalog(
        "UPDATE catalog_entities SET category = 'martial_melee' WHERE entity_id = 'weapon:dagger'",
    ) { catalog ->
        assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(catalog) }
    }

    @Test
    fun injectedAcceptedOrdinaryWeaponFailsClosedInRealSqlite() = changedWeaponCatalog(
        """
        INSERT INTO catalog_entities
        SELECT 'weapon:unreviewed', 'weapon:unreviewed', domain, category, name_ru, name_en,
               admission, magic_nature, source_hash
          FROM catalog_entities WHERE entity_id = 'weapon:dagger'
        """.trimIndent(),
        """
        INSERT INTO mech_equipment (entity_id, domain, damage_dice, mastery, damage_type, properties_json,
                                    range_normal_ft, range_long_ft)
        SELECT 'weapon:unreviewed', domain, damage_dice, mastery, damage_type, properties_json,
               range_normal_ft, range_long_ft
          FROM mech_equipment WHERE entity_id = 'weapon:dagger'
        """.trimIndent(),
        """
        INSERT INTO entity_facets
        SELECT 'weapon:unreviewed', axis, concept_id FROM entity_facets WHERE entity_id = 'weapon:dagger'
        """.trimIndent(),
    ) { catalog ->
        assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(catalog) }
    }
}

private fun changedWeaponCatalog(vararg changes: String, action: (SqliteCatalogAdapter) -> Unit) {
    val source = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    val path = Files.createTempDirectory("aetherion-campaign-weapon-").resolve("catalog.sqlite")
    Files.copy(source, path)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.createStatement().use { statement ->
            statement.execute("PRAGMA journal_mode = MEMORY")
            changes.forEach(statement::addBatch)
            statement.executeBatch()
        }
    }
    val hash = Sha256(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))))
    SqliteCatalogAdapter(path, hash).use(action)
}
