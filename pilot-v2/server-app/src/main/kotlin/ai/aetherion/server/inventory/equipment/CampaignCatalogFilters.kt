package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.CatalogKeys
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.rules.HeroArmorCategory

internal fun HeroArmorCategory.catalogFilter() = CatalogKeys.category(CatalogDomain.ARMOR, name.lowercase())

private val supportedProperties = setOf(WeaponProperty.LIGHT, WeaponProperty.FINESSE, WeaponProperty.THROWN, WeaponProperty.VERSATILE)
private val melee = listOf(WeaponCategory.SIMPLE_MELEE, WeaponCategory.MARTIAL_MELEE)
private val unsupportedProperties = WeaponProperty.entries.filterNot { it in supportedProperties }

/** ADR-0040. Reuse the same expression against the full catalog and the reviewed weapon batch. */
internal val campaignWeaponFilter = CatalogFilter.All(
    listOf(
        CatalogFilter.AnyOf(melee.map { CatalogKeys.weaponCategory(it) }),
        CatalogFilter.Not(CatalogFilter.AnyOf(unsupportedProperties.map { CatalogKeys.property(it) })),
    ),
)
