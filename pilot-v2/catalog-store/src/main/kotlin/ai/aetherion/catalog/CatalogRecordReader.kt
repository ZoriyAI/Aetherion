package ai.aetherion.catalog

import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.EquipmentFacts
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.SpellFacts
import ai.aetherion.domain.WeaponFacts
import java.sql.Connection
import java.sql.ResultSet

internal fun readCatalogRecord(rows: ResultSet, connection: Connection, weapon: WeaponFacts?): CatalogRecord {
    val id = BlueprintId(rows.getString("entity_id"))
    return CatalogRecord(
        id,
        CatalogDomain.valueOf(rows.getString("domain").uppercase()),
        CatalogAdmission.valueOf(rows.getString("admission").uppercase()),
        MagicNature.valueOf(rows.getString("magic_nature").uppercase()),
        CatalogFacts(equipment(connection, id)?.copy(weapon = weapon), monster(connection, id), spell(connection, id)),
    )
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
    )
} else {
    null
}

private fun monster(connection: Connection, id: BlueprintId): MonsterFacts? =
    connection.prepareStatement("SELECT * FROM mech_monsters WHERE entity_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use(::monsterFacts)
    }

private fun monsterFacts(rows: ResultSet): MonsterFacts? = if (rows.next()) {
    MonsterFacts(
        rows.getDouble("cr"),
        ArmorClass(rows.getInt("ac")),
        HitPoints(rows.getInt("hp")),
        rows.nullableInt("walk_ft")?.let(::Feet),
        rows.nullableInt("swim_ft")?.let(::Feet),
        rows.nullableInt("fly_ft")?.let(::Feet),
    )
} else {
    null
}

private fun spell(connection: Connection, id: BlueprintId): SpellFacts? =
    connection.prepareStatement("SELECT * FROM mech_spells WHERE entity_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use(::spellFacts)
    }

private fun spellFacts(rows: ResultSet): SpellFacts? = if (rows.next()) {
    SpellFacts(
        rows.getInt("level"),
        rows.getBoolean("ritual"),
        rows.getBoolean("concentration"),
        rows.getString("casting_time"),
    )
} else {
    null
}

private fun ResultSet.nullableInt(column: String): Int? = getInt(column).let { if (wasNull()) null else it }

private fun ResultSet.nullableLong(column: String): Long? = getLong(column).let { if (wasNull()) null else it }

private fun ResultSet.nullableDouble(column: String): Double? = getDouble(column).let { if (wasNull()) null else it }
