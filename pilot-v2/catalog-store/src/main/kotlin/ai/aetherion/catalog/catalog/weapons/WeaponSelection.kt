package ai.aetherion.catalog

import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponFacts

/** Reuse the verified weapon batch. No extra SQL, graph load or lookup by localized text. */
fun selectAcceptedWeapons(rows: List<CatalogRecord>, filter: CatalogFilter): List<CatalogRecord> {
    val matches = weaponPredicate.compile(filter)
    return rows.filter { row ->
        require(row.admission == CatalogAdmission.ACCEPTED && row.domain == CatalogDomain.WEAPON)
        val weapon = requireNotNull(row.facts.equipment?.weapon)
        val facts = DiscoveryFacts(row.admission)
        val category = CatalogKeys.weaponCategory(requireNotNull(row.category))
        facts.terms[category.field] = mutableSetOf(category.code)
        facts.readProperties(weapon)
        matches(facts) == true
    }
}

// The source-reviewed WeaponFacts reader distinguishes a weapon with no properties from a non-weapon.
internal fun DiscoveryFacts.readProperties(weapon: WeaponFacts) {
    terms[CatalogKeys.property.field] = weapon.properties.mapTo(mutableSetOf()) { CatalogKeys.property(it).code }
}

private val weaponPredicate = DiscoveryPredicate(
    mapOf(
        "category" to WeaponCategory.entries.map { CatalogKeys.weaponCategory(it).code }.toSet(),
        CatalogKeys.property.field to CatalogKeys.property.terms,
    ),
) { true }
