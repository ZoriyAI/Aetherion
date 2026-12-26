package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignWeaponListingBoundaryTest {
    @Test
    fun oneAcceptedWeaponBatchBuildsCachedOptionsAndResolutionWithoutAliasesOrIndividualLookups() = catalog { catalog ->
        var listings = 0
        val counted = object : CatalogRepository by catalog {
            override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> {
                assertEquals(CatalogDomain.WEAPON, domain)
                listings++
                return catalog.listAccepted(domain)
            }

            override fun findRecord(id: BlueprintId): CatalogRecord? = error("Weapon selection must use its accepted batch")
        }
        val weapons = CampaignWeapons(counted)
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        repeat(2) {
            assertEquals(19, weapons.options().size)
            assertEquals(5, weapons.resolve(sheet, "weapon:dagger", "STR").attackBonus)
        }
        assertEquals(1, listings)
        assertEquals(0, catalog.diagnostics().aliasResolutions)
    }

    @Test
    fun enumerationOrderDoesNotChangeOptionsOrTraining() = catalog { catalog ->
        val reversed = object : CatalogRepository by catalog {
            override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> = catalog.listAccepted(domain).reversed()
        }
        assertEquals(CampaignWeapons(catalog).options(), CampaignWeapons(reversed).options())
    }

    @Test
    fun missingDuplicateOrUnreviewedBatchMembershipFailsClosed() = catalog { catalog ->
        val transforms: List<(List<CatalogRecord>) -> List<CatalogRecord>> = listOf(
            { it.filterNot { row -> row.id.raw == "weapon:dagger" } },
            { it + it.first() },
            { it + it.first().copy(id = BlueprintId("weapon:unreviewed")) },
        )
        transforms.forEach { transform ->
            val hostile = object : CatalogRepository by catalog {
                override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> = transform(catalog.listAccepted(domain))
            }
            assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(hostile) }
        }
    }
}

private fun catalog(action: (CatalogRepository) -> Unit) {
    val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(path, expectedCatalogHash()).use(action)
}
