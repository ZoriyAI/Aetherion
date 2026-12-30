package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class ReviewedCatalogProjectionTest {
    private val supplement = Files.readAllLines(Path.of(System.getProperty("aetherion.root"), "../docs/srd-review/srd521-mechanics.jsonl"))
        .map { ObjectMapper().readTree(it) }.associateBy { it.required("entityKey").textValue() }

    @Test
    fun `all reviewed monster columns survive the real database projection`() = withRealCatalog { _, catalog ->
        val source = reviewedRows("monster")
        assertEquals(331, source.size)
        source.forEach { row ->
            val id = BlueprintId(row["entityKey"].textValue())
            val facts = requireNotNull(catalog.findRecord(id)?.facts?.monster)
            val annotation = supplement[id.raw]
            assertEquals(facts.fly != null, annotation != null, id.raw)
            assertEquals(annotation?.required("value")?.booleanValue(), facts.hover, id.raw)
            assertEquals(annotation?.get("movementChoice")?.textValue(), facts.movementChoice?.name?.lowercase(), id.raw)
            assertReviewedMonster(row.required("mechanics"), facts, id, catalog as MonsterReferencePort)
        }
    }

    @Test
    fun `all reviewed spells retain school components duration classes and SRD range`() = withRealCatalog { _, catalog ->
        val source = reviewedRows("spell")
        assertEquals(339, source.size)
        source.forEach { row ->
            val facts = requireNotNull(catalog.findRecord(BlueprintId(row["entityKey"].textValue()))?.facts?.spell)
            val data = row.required("mechanics")
            assertEquals(data["school"].textValue(), facts.school?.name?.lowercase())
            assertEquals(data["castingTime"].textValue(), facts.castingTime)
            assertEquals(data["duration"].textValue(), facts.durationText)
            assertEquals(data["components"].map { it.textValue() }.toSet(), facts.components?.map { it.name }?.toSet())
            assertEquals(data["classes"].map { it.textValue() }.toSet(), facts.classes?.map { it.name.lowercase() }?.toSet())
            assertNull(data.get("range"))
            assertEquals(supplement.getValue(row["entityKey"].textValue()).required("value").textValue(), facts.rangeText)
        }
    }

    @Test
    fun `all reviewed armor columns retain nullable source values`() = withRealCatalog { _, catalog ->
        val source = reviewedRows("armor")
        assertEquals(13, source.size)
        source.forEach { row ->
            val facts = requireNotNull(catalog.findRecord(BlueprintId(row["entityKey"].textValue()))?.facts?.equipment?.armor)
            val data = row.required("mechanics")
            assertEquals(data["addsDexMod"].booleanValue(), facts.addsDexModifier)
            assertEquals(data.get("dexModCap")?.intValue(), facts.dexModifierCap?.value)
            assertEquals(data["isBonusAc"].booleanValue(), facts.bonusArmorClass)
            assertEquals(data["stealthDisadvantage"].booleanValue(), facts.stealthDisadvantage)
            assertEquals(data.get("strMinimum")?.intValue(), facts.strengthMinimum?.value)
            assertEquals(data.get("donTime")?.textValue(), facts.donTime)
            assertEquals(data.get("doffTime")?.textValue(), facts.doffTime)
        }
    }
}

internal fun reviewedRows(domain: String): List<JsonNode> {
    val path = Path.of(System.getProperty("aetherion.root"), "../docs/srd-review/entities.$domain.jsonl")
    val mapper = ObjectMapper()
    return Files.readAllLines(path).filter { it.isNotBlank() }.map { mapper.readTree(it) }
}
