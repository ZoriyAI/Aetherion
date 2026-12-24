package ai.aetherion.catalog

import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.EquipmentFacts
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.SpellFacts
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue

internal fun assertStructuredFacts(source: RealCatalogSource, record: CatalogRecord) {
    assertEquipment(source.equipment[record.id], record.facts.equipment, record.id.raw)
    assertMonster(source.monsters[record.id], record.facts.monster, record.id.raw)
    assertSpell(source.spells[record.id], record.facts.spell, record.id.raw)
}

private fun assertEquipment(row: SourceCatalogRow?, facts: EquipmentFacts?, id: String) {
    if (row == null) {
        assertNull(facts, "$id has no equipment source row")
        return
    }
    val actual = requireNotNull(facts) { "$id lost its equipment facts" }
    assertEquals(row.longOrNull("base_cost_cp"), actual.baseCostCp, id)
    assertEquals(row.doubleOrNull("weight_lb"), actual.weightLb?.value, id)
    assertEquals(row.intOrNull("base_ac"), actual.baseAc?.value, id)
    assertEquals(row["damage_dice"], actual.damageDice, id)
    assertEquals(row.intOrNull("fixed_damage"), actual.fixedDamage, id)
    assertEquals(row["mastery"], actual.mastery, id)
}

private fun assertMonster(row: SourceCatalogRow?, facts: MonsterFacts?, id: String) {
    if (row == null) {
        assertNull(facts, "$id has no monster source row")
        return
    }
    val actual = requireNotNull(facts) { "$id lost its monster facts" }
    assertEquals(requireNotNull(row.doubleOrNull("cr")), actual.challengeRating, id)
    assertEquals(requireNotNull(row.intOrNull("ac")), actual.armorClass.value, id)
    assertEquals(requireNotNull(row.intOrNull("hp")), actual.hitPoints.value, id)
    assertEquals(row.intOrNull("walk_ft"), actual.walk?.value, id)
    assertEquals(row.intOrNull("swim_ft"), actual.swim?.value, id)
    assertEquals(row.intOrNull("fly_ft"), actual.fly?.value, id)
    assertTrue(actual.challengeRating >= 0, id)
}

private fun assertSpell(row: SourceCatalogRow?, facts: SpellFacts?, id: String) {
    if (row == null) {
        assertNull(facts, "$id has no spell source row")
        return
    }
    val actual = requireNotNull(facts) { "$id lost its spell facts" }
    assertEquals(requireNotNull(row.intOrNull("level")), actual.circle, id)
    assertEquals(requireNotNull(row.intOrNull("ritual")) != 0, actual.ritual, id)
    assertEquals(requireNotNull(row.intOrNull("concentration")) != 0, actual.concentration, id)
    assertTrue(row.text("casting_time").isNotBlank(), id)
    assertTrue(actual.circle in 0..9, id)
}
