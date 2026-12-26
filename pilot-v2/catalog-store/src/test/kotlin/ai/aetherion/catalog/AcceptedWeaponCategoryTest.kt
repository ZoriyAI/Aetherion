package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.WeaponCategory
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.sql.DriverManager

internal class AcceptedWeaponCategoryTest {
    @Test
    fun acceptedListingMatchesIndependentSqliteMembershipForEveryDomain() = withRealCatalog { source, catalog ->
        CatalogDomain.entries.forEach { domain ->
            val expected = source.entities.filterValues {
                it.text("domain") == domain.name.lowercase() && it.text("admission") == "accepted"
            }.keys.sortedBy { it.raw }
            assertEquals(expected, catalog.listAccepted(domain).map { it.id }, domain.name)
        }
    }

    @Test
    fun allWeaponCategoriesMatchReviewedSourceAndOtherDomainsRemainSeparate() = withRealCatalog { source, catalog ->
        val rows = catalog.listAccepted(CatalogDomain.WEAPON)
        val reviewed = readWeaponTestSource()
        assertEquals(38, rows.size)
        assertEquals(reviewed.keys, rows.map { it.id }.toSet())
        assertEquals(
            mapOf(
                WeaponCategory.SIMPLE_MELEE to 10,
                WeaponCategory.MARTIAL_MELEE to 18,
                WeaponCategory.SIMPLE_RANGED to 4,
                WeaponCategory.MARTIAL_RANGED to 6,
            ),
            rows.groupingBy { it.category }.eachCount(),
        )
        rows.forEach { row ->
            val expected = reviewed.getValue(row.id).required("mechanics").required("category").textValue()
            assertEquals(expected, row.category?.name?.lowercase(), row.id.raw)
            assertEquals(expected, source.entities.getValue(row.id).text("category"))
            assertNotNull(row.facts.equipment?.weapon)
        }
        CatalogDomain.entries.filter { it != CatalogDomain.WEAPON }.forEach { domain ->
            catalog.listAccepted(domain).forEach { assertNull(it.category) }
        }
    }

    @Test
    fun referenceWeaponRemainsFindableButNeverAppearsInAcceptedListing() {
        val path = Files.createTempDirectory("aetherion-accepted-weapon-").resolve("catalog.sqlite")
        Files.copy(referenceCatalogPath(), path)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("PRAGMA journal_mode = MEMORY")
                statement.executeUpdate("UPDATE catalog_entities SET admission = 'reference' WHERE entity_id = 'weapon:dagger'")
            }
        }
        SqliteCatalogAdapter(path, fileHash(path)).use { catalog ->
            val id = BlueprintId("weapon:dagger")
            assertEquals(CatalogAdmission.REFERENCE, catalog.findRecord(id)?.admission)
            assertEquals(WeaponCategory.SIMPLE_MELEE, catalog.findRecord(id)?.category)
            assertEquals(37, catalog.listAccepted(CatalogDomain.WEAPON).size)
            assertEquals(false, catalog.listAccepted(CatalogDomain.WEAPON).any { it.id == id })
        }
    }
}
