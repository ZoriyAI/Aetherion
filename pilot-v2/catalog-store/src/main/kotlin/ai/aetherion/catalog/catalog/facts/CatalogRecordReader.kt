package ai.aetherion.catalog

import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.EquipmentFacts
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponFacts
import com.fasterxml.jackson.core.JsonProcessingException
import java.sql.Connection
import java.sql.ResultSet

internal fun readCatalogRecord(rows: ResultSet, connection: Connection, weapon: WeaponFacts?): CatalogRecord = try {
    val id = BlueprintId(rows.getString("entity_id"))
    CatalogRecord(
        id,
        CatalogDomain.valueOf(rows.getString("domain").uppercase()),
        CatalogAdmission.valueOf(rows.getString("admission").uppercase()),
        MagicNature.valueOf(rows.getString("magic_nature").uppercase()),
        CatalogFacts(equipment(connection, id)?.copy(weapon = weapon), monster(connection, id), spell(connection, id)),
        if (rows.getString("domain") == "weapon") WeaponCategory.valueOf(rows.getString("category").uppercase()) else null,
    )
} catch (failure: IllegalArgumentException) {
    throw StorageFailure.Integrity("Invalid typed catalog facts", failure)
} catch (failure: JsonProcessingException) {
    throw StorageFailure.Integrity("Invalid structured catalog facts", failure)
}

private fun equipment(connection: Connection, id: BlueprintId): EquipmentFacts? =
    connection.prepareStatement("SELECT * FROM mech_equipment WHERE entity_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use(::equipmentFacts)
    }

private fun equipmentFacts(rows: ResultSet): EquipmentFacts? = if (rows.next()) {
    EquipmentFacts(
        rows.nullableLong("base_cost_cp"),
        rows.nullableDouble("weight_lb")?.let(::Pounds),
        rows.nullableInt("base_ac")?.let(::ArmorClass),
        rows.getString("damage_dice"),
        rows.nullableInt("fixed_damage"),
        rows.getString("mastery"),
        armor = armorFacts(rows),
    )
} else {
    null
}
