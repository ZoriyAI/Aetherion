package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WeaponFacts
import java.sql.Connection

private const val SELECT_WEAPONS = """
    SELECT c.entity_id, c.category, m.*, f.concept_id
      FROM catalog_entities c LEFT JOIN mech_equipment m ON m.entity_id = c.entity_id
      LEFT JOIN entity_facets f ON c.entity_id = f.entity_id AND f.axis = 'damage_type'
     WHERE c.domain = 'weapon'
"""

internal fun readVerifiedWeapons(connection: Connection): Map<BlueprintId, WeaponFacts> {
    val reader = ReviewedWeaponReader()
    return connection.createStatement().use { statement ->
        statement.executeQuery(SELECT_WEAPONS).use { rows ->
            buildMap {
                while (rows.next()) {
                    val id = BlueprintId(rows.getString("entity_id"))
                    val facts = reader.read(rows)
                    if (rows.getString("concept_id") != "dmg:" + facts.damageType.name.lowercase()) {
                        throw StorageFailure.Integrity("Weapon damage type differs from its catalog facet")
                    }
                    require(put(id, facts) == null) { "Repeated catalog weapon" }
                }
            }
        }
    }
}
