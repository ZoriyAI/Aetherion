package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.json.JsonMapper
import java.security.MessageDigest
import java.util.HexFormat

internal data class ReviewedWeapon(val id: BlueprintId, val digest: Sha256, val facts: WeaponFacts)

internal class ReviewedWeaponReader {
    private val mapper = JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
        .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build()
    private val tags = WeaponProperty.entries.associateBy { it.name.lowercase().replace('_', '-') }
    private val dice = Regex("([1-9][0-9]*)d(4|6|8|10|12)")
    private val fixed = Regex("[1-9][0-9]*")

    fun read(): Map<BlueprintId, ReviewedWeapon> {
        val bytes = requireNotNull(javaClass.getResourceAsStream("/entities.weapon.jsonl")).use { it.readBytes() }
        val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))
        check(hash == "a15e434992f380e3c955d7d30ca502bc5bdf532caa3ca9a3891c5171d1b4e922")
        val entries = bytes.decodeToString().lines().filter { it.isNotBlank() }.map { parse(mapper.readTree(it)) }
        return entries.associateBy { it.id }.also { check(it.size == entries.size) }
    }

    private fun parse(row: JsonNode): ReviewedWeapon {
        require(row.text("domain") == "weapon")
        return ReviewedWeapon(BlueprintId(row.text("entityKey")), Sha256(row.text("content_sha256")), mechanics(row.required("mechanics")))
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
