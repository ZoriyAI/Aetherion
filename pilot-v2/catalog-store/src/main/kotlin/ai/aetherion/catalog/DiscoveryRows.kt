package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.RuleGraph
import ai.aetherion.domain.WeaponFacts
import java.sql.Connection
import java.sql.ResultSet

/** No localized or descriptive columns participate in selection. */
private const val FACTS = """
    SELECT c.entity_id, c.admission, c.domain, c.category, c.magic_nature,
           e.base_cost_cp, e.weight_lb, e.base_ac, e.dex_mod_cap,
           e.str_minimum, e.range_normal_ft, e.range_long_ft, e.adds_dex_mod, e.is_bonus_ac, e.stealth_disadvantage,
           s.level, s.ritual, s.concentration, s.components_json, s.classes_json,
           m.cr, m.ac, m.hp, m.xp, m.walk_ft, m.swim_ft, m.fly_ft, m.climb_ft, m.burrow_ft, m.hover
    FROM catalog_entities c
    LEFT JOIN mech_equipment e USING (entity_id)
    LEFT JOIN mech_spells s USING (entity_id)
    LEFT JOIN mech_monsters m USING (entity_id)
    ORDER BY c.entity_id
"""

internal fun discoveryRows(
    connection: Connection,
    vocabulary: DiscoveryVocabulary,
    graph: RuleGraph,
    weapons: Map<BlueprintId, WeaponFacts>,
): Map<BlueprintId, DiscoveryFacts> {
    val records = linkedMapOf<BlueprintId, DiscoveryFacts>()
    connection.eachRow(FACTS) { row ->
        val id = BlueprintId(row.getString("entity_id"))
        val entry = DiscoveryFacts(CatalogAdmission.valueOf(row.getString("admission").uppercase()))
        require(records.put(id, entry) == null)
        entry.readTerms(row, vocabulary)
        weapons[id]?.let { weapon ->
            entry.readProperties(weapon)
            entry.add(vocabulary, CatalogKeys.mastery.field, CatalogKeys.mastery(weapon.mastery).code)
        }
        graph.parts(id).mapNotNull { it.material }.forEach { entry.add(vocabulary, "material", it.raw) }
    }
    connection.eachRow("SELECT entity_id, axis, concept_id FROM entity_facets") {
        val row = records.getValue(BlueprintId(it.getString(1)))
        val axis = it.getString(2)
        val concept = it.getString(3)
        if (axis == "domain") require(row.terms.getValue(axis).single() == concept)
        row.add(vocabulary, axis, concept)
    }
    connection.eachRow("SELECT entity_id, material_id FROM entity_parts WHERE material_id IS NOT NULL") {
        records.getValue(BlueprintId(it.getString(1))).add(vocabulary, "material", it.getString(2))
    }
    return records
}

private fun DiscoveryFacts.readTerms(row: ResultSet, vocabulary: DiscoveryVocabulary) {
    val domain = CatalogDomain.valueOf(row.getString("domain").uppercase())
    add(vocabulary, "domain", CatalogKeys.domain(domain).code)
    add(vocabulary, "category", CatalogKeys.category(domain, row.getString("category")).code)
    add(vocabulary, "magic_nature", row.getString("magic_nature"))
    readList(row, vocabulary, "classes_json", "spell_class")
    readList(row, vocabulary, "components_json", "spell_component")
    catalogFlags.forEach { field -> row.nullableBoolean(field)?.let { add(vocabulary, field, it.toString()) } }
    CatalogMeasure.entries.forEach { key -> row.getString(key.field)?.let { numbers[key.field] = it.toBigDecimal() } }
}

private fun DiscoveryFacts.readList(row: ResultSet, vocabulary: DiscoveryVocabulary, column: String, field: String) {
    val codes = CatalogJsonFacts.strings(row.getString(column)) ?: return
    terms[field] = mutableSetOf()
    codes.forEach { add(vocabulary, field, it) }
}
