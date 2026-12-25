package ai.aetherion.catalog

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.ArmorFacts
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CreatureSize
import ai.aetherion.domain.CreatureType
import ai.aetherion.domain.DexterityModifierCap
import ai.aetherion.domain.ExperiencePoints
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MonsterActionFact
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.MovementChoice
import ai.aetherion.domain.SpellFacts
import ai.aetherion.domain.SpellSchool
import java.sql.Connection
import java.sql.ResultSet

internal fun armorFacts(rows: ResultSet): ArmorFacts? {
    if (rows.nullableInt("base_ac") == null) return null
    return ArmorFacts(
        rows.nullableBoolean("adds_dex_mod"),
        rows.nullableInt("dex_mod_cap")?.let(::DexterityModifierCap),
        rows.nullableBoolean("is_bonus_ac"),
        rows.nullableBoolean("stealth_disadvantage"),
        rows.nullableInt("str_minimum")?.let(::AbilityScore),
        rows.getString("don_time"),
        rows.getString("doff_time"),
    )
}

internal fun monster(connection: Connection, id: BlueprintId): MonsterFacts? =
    connection.prepareStatement("SELECT * FROM mech_monsters WHERE entity_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use(::monsterRow)
    }

private fun monsterRow(rows: ResultSet): MonsterFacts? = if (rows.next()) monsterFacts(rows) else null

private fun monsterFacts(rows: ResultSet): MonsterFacts = MonsterFacts(
    requireNotNull(rows.nullableDouble("cr")),
    ArmorClass(requireNotNull(rows.nullableInt("ac"))),
    HitPoints(requireNotNull(rows.nullableInt("hp"))),
    rows.nullableInt("walk_ft")?.let(::Feet),
    rows.nullableInt("swim_ft")?.let(::Feet),
    rows.nullableInt("fly_ft")?.let(::Feet),
    rows.nullableInt("climb_ft")?.let(::Feet),
    rows.nullableInt("burrow_ft")?.let(::Feet),
    rows.nullableBoolean("hover"),
    rows.nullableLong("xp")?.let(::ExperiencePoints),
    catalogEnum<CreatureSize>(rows.getString("size")),
    catalogEnum<CreatureType>(rows.getString("creature_type")),
    CatalogJsonFacts.abilities(rows.getString("abilities_json")),
    CatalogJsonFacts.actions(rows.getString("actions_json"))?.indices?.map {
        MonsterActionFact(BlueprintId(rows.getString("entity_id")), it)
    },
    CatalogJsonFacts.strings(rows.getString("senses_json")),
    CatalogJsonFacts.strings(rows.getString("resistances_json")),
    CatalogJsonFacts.strings(rows.getString("immunities_json")),
    catalogEnum<MovementChoice>(rows.getString("movement_choice")),
    ReviewedTraits.lookup(BlueprintId(rows.getString("entity_id"))),
)

internal fun spell(connection: Connection, id: BlueprintId): SpellFacts? =
    connection.prepareStatement("SELECT * FROM mech_spells WHERE entity_id = ?").use { query ->
        query.setString(1, id.raw)
        query.executeQuery().use(::spellRow)
    }

private fun spellRow(rows: ResultSet): SpellFacts? = if (rows.next()) spellFacts(rows) else null

private fun spellFacts(rows: ResultSet): SpellFacts = SpellFacts(
    requireNotNull(rows.nullableInt("level")),
    requireNotNull(rows.nullableBoolean("ritual")),
    requireNotNull(rows.nullableBoolean("concentration")),
    rows.getString("casting_time"),
    catalogEnum<SpellSchool>(rows.getString("school")),
    requireNotNull(rows.getString("range_text")),
    catalogEnumSet(rows.getString("components_json")),
    rows.getString("duration_text"),
    catalogEnumSet(rows.getString("classes_json")),
)
