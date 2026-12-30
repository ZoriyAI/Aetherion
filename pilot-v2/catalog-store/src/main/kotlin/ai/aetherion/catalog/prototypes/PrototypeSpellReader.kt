package ai.aetherion.catalog

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.SpellCastingTimeParser
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool
import java.sql.Connection
import java.sql.ResultSet
import java.util.Collections

/** Maps normalized database relations into the thin public composition; dictionary codes are checked by domain types. */
internal class PrototypeSpellReader(private val connection: Connection) {
    fun read(): List<SpellPrototypeRow> = connection.createStatement().use { statement ->
        statement.executeQuery(query).use { rows -> buildList { while (rows.next()) add(spell(rows)) } }
    }

    private fun spell(rows: ResultSet): SpellPrototypeRow {
        val id = rows.getString("entity_id")
        require(id.startsWith("spell:") && rows.getString("domain") == "spell")
        val header = PrototypeHeader(
            id,
            rows.getString("order_key"),
            rows.getInt("version"),
            SpellSchool.valueOf(rows.getString("school")),
            range(rows),
            codes("SELECT c.code FROM spell_class s JOIN class c ON c.id=s.class_id WHERE s.spell_id=?", rows.getInt("id"))
                .map(SpellClass::valueOf).toSet().immutable(),
        )
        val casting = PrototypeCasting(
            rows.getInt("circle"),
            SpellCastingTimeParser.parse(rows.getString("timing")).timing,
            codes(
                "SELECT c.code FROM casting_component s JOIN component c ON c.id=s.component_id WHERE s.casting_id=?",
                rows.getInt("casting_id"),
            ).map(SpellComponent::valueOf).toSet().immutable(),
        )
        require(header.classes.isNotEmpty() && casting.components.isNotEmpty())
        return SpellPrototypeRow(header, casting, effect(rows))
    }

    private fun effect(rows: ResultSet) = PrototypeEffect(
        rows.getString("family"),
        PrototypeRoll(rows.getInt("count"), rows.getInt("sides"), rows.getInt("bonus"), rows.getString("damage")?.let(DamageType::valueOf)),
        PrototypeAttack(rows.getString("mode"), rows.getString("upgrade"), rows.getString("rider")),
        rows.getString("save"),
    )

    private fun range(rows: ResultSet): SpellRange = when (rows.getString("kind")) {
        "TOUCH" -> SpellRange.Touch
        "FEET" -> SpellRange.DistanceFeet(Feet(rows.getInt("feet")))
        else -> error("Unsupported prototype range")
    }

    private fun codes(sql: String, id: Int): Set<String> = connection.prepareStatement(sql).use { statement ->
        statement.setInt(1, id)
        statement.executeQuery().use { rows -> buildSet { while (rows.next()) add(rows.getString(1)) } }
    }

    private fun <T> Set<T>.immutable(): Set<T> = Collections.unmodifiableSet(this)

    private val query = """
        SELECT s.id, s.order_key, s.version, s.casting_id, r.entity_id, r.domain,
               sc.code AS school, re.kind, re.feet, ca.circle, ti.code AS timing,
               f.code AS family, di.count, di.sides, di.bonus, da.code AS damage,
               mo.code AS mode, up.code AS upgrade, sa.code AS save, ri.code AS rider
        FROM spell s
        JOIN reference r ON r.id=s.reference_id JOIN school sc ON sc.id=s.school_id
        JOIN reach re ON re.id=s.reach_id JOIN casting ca ON ca.id=s.casting_id
        JOIN timing ti ON ti.id=ca.timing_id JOIN effect e ON e.id=s.effect_id
        JOIN family f ON f.id=e.family_id JOIN dice di ON di.id=e.dice_id
        LEFT JOIN damage da ON da.id=e.damage_id LEFT JOIN mode mo ON mo.id=e.mode_id
        LEFT JOIN upgrade up ON up.id=e.upgrade_id LEFT JOIN save sa ON sa.id=e.save_id
        LEFT JOIN rider ri ON ri.id=e.rider_id ORDER BY s.ordinal
    """.trimIndent()
}
