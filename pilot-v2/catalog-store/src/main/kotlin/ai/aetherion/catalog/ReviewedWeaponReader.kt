package ai.aetherion.catalog

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.json.JsonMapper

internal class ReviewedWeaponReader {
    private val mapper = JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build()
    private val tags = WeaponProperty.entries.associateBy { it.name.lowercase().replace('_', '-') }
    private val dice = Regex("([1-9][0-9]*)d(4|6|8|10|12)")
    private val fixed = Regex("[1-9][0-9]*")

    fun read(rows: java.sql.ResultSet): WeaponFacts {
        val data = mapper.createObjectNode()
        mapOf(
            "category" to "category",
            "damageType" to "damage_type",
            "mastery" to "mastery",
            "versatileDice" to "versatile_dice",
        ).forEach { (key, column) -> rows.getString(column)?.let { data.put(key, it) } }
        val dice = rows.getString("damage_dice")
        val fixed = rows.nullableInt("fixed_damage")
        require((dice == null) != (fixed == null)) { "Weapon must have either dice or fixed damage" }
        data.put("damageDice", dice ?: requireNotNull(fixed).toString())
        rows.getString("properties_json")?.let { data.set<JsonNode>("properties", mapper.readTree(it)) }
        rows.nullableInt("range_normal_ft")?.let { data.put("rangeNormalFt", it) }
        rows.nullableInt("range_long_ft")?.let { data.put("rangeLongFt", it) }
        return mechanics(data)
    }

    internal fun mechanics(data: JsonNode): WeaponFacts {
        val amount = data.text("damageDice")
        val constant = if (fixed.matches(amount)) amount.toInt() else null
        val category = data.text("category")
        require(category in setOf("simple_melee", "martial_melee", "simple_ranged", "martial_ranged"))
        return WeaponFacts(
            properties(data.get("properties")),
            DamageType.valueOf(data.text("damageType").uppercase()),
            if (constant == null) parseDice(amount) else null,
            constant,
            WeaponMastery.valueOf(data.text("mastery").uppercase()),
            category.endsWith("_ranged"),
            data.feet("rangeNormalFt"),
            data.feet("rangeLongFt"),
            data.get("versatileDice")?.let { parseDice(data.text("versatileDice")) },
        )
    }

    private fun properties(values: JsonNode?): Set<WeaponProperty> {
        if (values == null || values.isNull) return emptySet()
        require(values.isArray) { "Weapon properties must be an array" }
        val properties = values.map { value ->
            require(value.isTextual)
            requireNotNull(tags[value.textValue()]) { "Unknown weapon property" }
        }.toSet()
        require(values.size() == properties.size) { "Repeated weapon property" }
        return properties
    }

    private fun parseDice(raw: String): DamageDice {
        val match = requireNotNull(dice.matchEntire(raw)) { "Invalid weapon damage" }
        return DamageDice(DiceCount(match.groupValues[1].toInt()), DieSides(match.groupValues[2].toInt()))
    }

    private fun JsonNode.text(key: String) = required(key).also { require(it.isTextual) }.textValue()
    private fun JsonNode.feet(key: String) = get(key)?.let {
        require(it.isInt)
        Feet(it.intValue())
    }
}
