package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.WeaponFacts
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import java.nio.file.Files
import java.nio.file.Path

internal fun readWeaponTestSource(): Map<BlueprintId, JsonNode> {
    val path = Path.of(System.getProperty("aetherion.root"), "../docs/srd-review/entities.weapon.jsonl")
    val mapper = ObjectMapper()
    val rows = Files.readAllLines(path).filter { it.isNotBlank() }.map { mapper.readTree(it) }
    return rows.associateBy { BlueprintId(it.required("entityKey").textValue()) }
        .also { assertEquals(rows.size, it.size, "Reviewed weapon identifiers must be unique") }
}

internal fun assertReviewedWeapon(row: JsonNode, actual: WeaponFacts) {
    val id = row.required("entityKey").textValue()
    val mechanics = row.required("mechanics")
    val properties = mechanics.get("properties")?.map { it.textValue() }?.toSet() ?: emptySet()
    assertEquals(properties, actual.properties.map { it.name.lowercase().replace('_', '-') }.toSet(), id)
    assertEquals(if ("two-handed" in properties) 2 else 1, actual.handsRequired.value, id)
    assertEquals(mechanics.required("damageType").textValue(), actual.damageType.name.lowercase(), id)
    assertEquals(mechanics.required("mastery").textValue(), actual.mastery.name.lowercase(), id)
    assertEquals(mechanics.required("category").textValue().endsWith("_ranged"), actual.ranged, id)
    assertEquals(mechanics.get("rangeNormalFt")?.intValue(), actual.normalRange?.value, id)
    assertEquals(mechanics.get("rangeLongFt")?.intValue(), actual.longRange?.value, id)
    assertReviewedDamage(mechanics.required("damageDice").textValue(), actual, id)
    assertDiceText(mechanics.get("versatileDice")?.textValue(), actual.versatileDamage, id)
}

private fun assertReviewedDamage(source: String, actual: WeaponFacts, id: String) {
    if (source.contains('d')) {
        assertNull(actual.fixedDamage, id)
        assertDiceText(source, actual.damage, id)
        assertEquals(source.substringBefore('d').toInt(), actual.diceCount?.value, id)
        assertEquals(source.substringAfter('d').toInt(), actual.diceSides?.value, id)
    } else {
        assertEquals(source.toInt(), actual.fixedDamage, id)
        assertNull(actual.damage, id)
        assertNull(actual.diceCount, id)
        assertNull(actual.diceSides, id)
    }
}

private fun assertDiceText(expected: String?, actual: DamageDice?, id: String) {
    assertEquals(expected, actual?.let { "${it.count.value}d${it.sides.value}" }, id)
}
