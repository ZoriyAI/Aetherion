package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WeaponFacts
import java.sql.Connection
import java.sql.ResultSet

private const val SELECT_WEAPONS = """
    SELECT c.entity_id, c.source_hash, m.damage_dice, m.fixed_damage, m.mastery, f.concept_id
      FROM catalog_entities c LEFT JOIN mech_equipment m ON m.entity_id = c.entity_id
      LEFT JOIN entity_facets f ON c.entity_id = f.entity_id AND f.axis = 'damage_type'
     WHERE c.domain = 'weapon'
"""

internal fun readVerifiedWeapons(connection: Connection): Map<BlueprintId, WeaponFacts> {
    val source = ReviewedWeaponReader().read()
    val ids = connection.createStatement().use { statement ->
        statement.executeQuery(SELECT_WEAPONS).use { rows ->
            buildSet { while (rows.next()) add(verifyWeaponRow(rows, source)) }
        }
    }
    if (ids != source.keys) throw StorageFailure.Integrity("Weapon index differs from reviewed snapshot")
    return source.mapValues { it.value.facts }
}

private fun verifyWeaponRow(rows: ResultSet, source: Map<BlueprintId, ReviewedWeapon>): BlueprintId {
    val id = BlueprintId(rows.getString("entity_id"))
    val record = source[id] ?: throw StorageFailure.Integrity("Missing reviewed weapon")
    val facts = record.facts
    if (rows.getString("concept_id") != "dmg:" + facts.damageType.name.lowercase()) {
        throw StorageFailure.Integrity("Weapon damage type differs from its catalog facet")
    }
    checkDamage(rows, record)
    return id
}

private fun checkDamage(rows: ResultSet, record: ReviewedWeapon) {
    val facts = record.facts
    val dice = facts.damage?.let { "${it.count.value}d${it.sides.value}" }
    val fixed = rows.getInt("fixed_damage").let { if (rows.wasNull()) null else it }
    if (record.digest.raw != rows.getString("source_hash") ||
        dice != rows.getString("damage_dice") ||
        fixed != facts.fixedDamage ||
        facts.mastery.name.lowercase() != rows.getString("mastery")
    ) {
        throw StorageFailure.Integrity("Catalog weapon mechanics disagree with reviewed snapshot")
    }
}
