package ai.aetherion.server

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.databind.JsonNode

internal fun encodeWeapon(weapon: WeaponComponent): Map<String, Any?> = mapOf(
    "type" to "weapon", "weaponId" to weapon.weaponId.raw,
    "diceCount" to weapon.diceCount?.value, "diceSides" to weapon.diceSides?.value,
    "damageType" to weapon.damageType.name, "handsRequired" to weapon.handsRequired.value, "mastery" to weapon.mastery?.name,
    "ranged" to weapon.ranged, "finesse" to weapon.finesse, "light" to weapon.light,
    "normalRangeFt" to weapon.normalRangeFt.value, "longRangeFt" to weapon.longRangeFt.value,
    "properties" to weapon.properties.map { it.name }, "fixedDamage" to weapon.fixedDamage,
    "versatileDamage" to weapon.versatileDamage?.let { mapOf("count" to it.count.value, "sides" to it.sides.value) },
    "thrownRangeFt" to weapon.thrownRangeFt?.value, "longThrownRangeFt" to weapon.longThrownRangeFt?.value,
)

internal fun decodeWeapon(row: JsonNode): WeaponComponent {
    row.fieldsExactly(
        "type", "weaponId", "diceCount", "diceSides", "damageType", "handsRequired", "mastery", "ranged", "finesse", "light",
        "normalRangeFt", "longRangeFt", "properties", "fixedDamage", "versatileDamage", "thrownRangeFt", "longThrownRangeFt",
    )
    val properties = row.rows("properties").map { enumValueOf<WeaponProperty>(it.text()) }
    require(properties.distinct().size == properties.size)
    return WeaponComponent(
        WeaponId(row.text("weaponId")), row.optionalInt("diceCount")?.let(::DiceCount), row.optionalInt("diceSides")?.let(::DieSides),
        row.enum("damageType"), Hands(row.integer("handsRequired")), row.optionalEnum<WeaponMastery>("mastery"),
        row.flag("ranged"), row.flag("finesse"), row.flag("light"), Feet(row.integer("normalRangeFt")), Feet(row.integer("longRangeFt")),
        properties.toSet(), decodeDice(row.required("versatileDamage")), row.optionalInt("fixedDamage"),
        row.optionalInt("thrownRangeFt")?.let(::Feet), row.optionalInt("longThrownRangeFt")?.let(::Feet),
    )
}

private fun decodeDice(row: JsonNode): DamageDice? {
    if (row.isNull) return null
    row.fieldsExactly("count", "sides")
    return DamageDice(DiceCount(row.integer("count")), DieSides(row.integer("sides")))
}
