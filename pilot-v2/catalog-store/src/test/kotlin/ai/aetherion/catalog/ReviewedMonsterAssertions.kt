package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.MonsterActionFact
import ai.aetherion.domain.MonsterFacts
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals

internal fun assertReviewedMonster(data: JsonNode, actual: MonsterFacts, id: BlueprintId, texts: MonsterReferencePort) {
    assertEquals(data["size"].textValue(), actual.size?.name?.lowercase())
    assertEquals(data["creatureType"].textValue(), actual.creatureType?.name?.lowercase())
    assertEquals(data["xp"].longValue(), actual.experience?.value)
    assertEquals(data["speeds"].get("climb")?.intValue(), actual.climb?.value)
    assertEquals(data["speeds"].get("burrow")?.intValue(), actual.burrow?.value)
    assertEquals(data["speeds"].get("hover")?.booleanValue(), actual.hover)
    val abilities = requireNotNull(actual.abilities)
    assertEquals(
        listOf("str", "dex", "con", "int", "wis", "cha").map { data["abilities"][it].intValue() },
        listOf(
            abilities.strength,
            abilities.dexterity,
            abilities.constitution,
            abilities.intelligence,
            abilities.wisdom,
            abilities.charisma,
        )
            .map { it.value },
    )
    assertEquals(
        data.get("actions")?.mapIndexed { index, _ -> MonsterActionFact(id, index) },
        actual.actions,
    )
    assertEquals(
        data.get("actions")?.map { ReviewedActionText(it["name"].textValue(), it["desc"].textValue()) },
        actual.actions?.map(texts::referenceText),
    )
    assertEquals(data.get("senses")?.map { it.textValue() }, actual.senses)
    assertEquals(data.get("damageResistances")?.map { it.textValue() }, actual.resistances)
    assertEquals(data.get("damageImmunities")?.map { it.textValue() }, actual.immunities)
}
