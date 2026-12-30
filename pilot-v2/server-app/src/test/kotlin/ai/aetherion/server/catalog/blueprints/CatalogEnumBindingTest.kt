package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.CatalogFlag
import ai.aetherion.catalog.CatalogKeys
import ai.aetherion.catalog.CatalogMeasure
import ai.aetherion.catalog.CatalogSearch
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorCategory
import ai.aetherion.skin.SkinLocale
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CatalogEnumBindingTest {
    private fun withSearch(check: (CatalogSearch) -> Unit) {
        val directory = Path.of(System.getProperty("aetherion.root"), "data")
        SqliteCatalogAdapter(directory.resolve("catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            check(catalog.discovery(directory.resolve("stage2-graph.sqlite")))
        }
    }

    @Test
    fun presentationLanguagesAgreeWithClientTags() = withSearch { search ->
        assertEquals(SkinLocale.entries.associate { it.name to it.languageTag }, search.languages)
        assertThrows(IllegalArgumentException::class.java) { search.text(BlueprintId("weapon:dagger"), "XX") }
    }

    @Test
    fun everyCategoryAgreesWithTheReviewedCatalog() = withSearch { search ->
        HeroArmorCategory.entries.forEach { category ->
            val expected = HeroArmor.entries.filter { it.category == category }.map { it.blueprintId }.toSet()
            assertEquals(expected, search.find(category.catalogFilter()).toSet())
        }
        val weapons = WeaponCategory.entries.flatMap { search.find(CatalogKeys.weaponCategory(it)) }
        assertEquals(search.find(CatalogKeys.domain(CatalogDomain.WEAPON)), weapons.sortedBy { it.raw })
    }

    @Test
    fun campaignAndWholeCatalogAgreeOnEveryWeaponOption() = withSearch { search ->
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val options = CampaignWeapons(catalog).options().map { it.getValue("id") }
            assertEquals(19, options.size)
            assertEquals(options, search.find(campaignWeaponFilter).map { it.raw })
            assertEquals(0L, catalog.diagnostics().aliasResolutions)
        }
    }

    @Test
    fun typedFiltersComposeWithoutLabelLookups() = withSearch { search ->
        val conditions = listOf(
            HeroArmorCategory.MEDIUM.catalogFilter(),
            CatalogFlag.STEALTH_DISADVANTAGE(false),
            CatalogMeasure.BASE_AC.between(min = 14.toBigDecimal()),
            CatalogMeasure.BASE_COST_CP.between(max = 40000.toBigDecimal()),
        )
        assertEquals(listOf(BlueprintId("armor:breastplate")), search.find(CatalogFilter.All(conditions)))
        val mundane = CatalogKeys.magic(MagicNature.CONFIRMED_NO)
        assertEquals(emptyList<BlueprintId>(), search.find(CatalogFilter.All(conditions + mundane)))
        val arms = listOf(CatalogKeys.property(WeaponProperty.LIGHT), CatalogKeys.property(WeaponProperty.FINESSE))
        assertEquals(3, search.find(CatalogFilter.All(arms)).size)
    }

    @Test
    fun namesDescriptionsAndAliasesCannotBecomeFilters() = withSearch { search ->
        listOf("name_ru", "name_en", "description", "alias", "entity_id").forEach { field ->
            assertThrows(IllegalArgumentException::class.java) {
                search.find(CatalogFilter.Term(field, "Кираса"))
            }
        }
        assertThrows(IllegalArgumentException::class.java) { search.find(CatalogFilter.All(emptyList())) }
    }
}
