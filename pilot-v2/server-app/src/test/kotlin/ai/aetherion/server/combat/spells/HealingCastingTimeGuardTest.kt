package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class HealingCastingTimeGuardTest : HealingFixture() {
    @Test
    fun `changed unsupported or missing Cure Wounds casting time rejects before resources and dice`() {
        val wrongTimes = listOf(
            null,
            "",
            "bonus-action",
            "reaction",
            "1minute",
            "1 Action or Ritual",
            "2 Actions",
            "Action (Overgrowth) or 8 hours (Enrichment)",
        )
        for (raw in wrongTimes) {
            val before = state()
            val guarded = ReviewedHealing(withCastingTime(raw), engine)
            assertThrows(IllegalArgumentException::class.java) {
                guarded.perform(before, order, trigger, before.version, cure)
            }
            val caster = before.fighters.getValue(source)
            assertEquals(1, caster.resources.getValue(action).left)
            assertEquals(1, caster.resources.getValue(bonus).left)
            assertEquals(listOf(0, 0), caster.actor.slots.map { it.used.value })
            assertEquals(0L, before.version)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun `both catalog action syntaxes use the same reviewed server casting path`() {
        for (raw in listOf("action", "1 Action")) {
            faces.addAll(listOf(1, 1))
            val before = state()
            val guarded = ReviewedHealing(withCastingTime(raw), engine)
            val result = guarded.perform(before, order, trigger, before.version, cure)
            val caster = result.state.fighters.getValue(source)
            assertEquals(0, caster.resources.getValue(action).left)
            assertEquals(1, caster.actor.slots.first().used.value)
            assertEquals(5, result.restored.value)
        }
        assertEquals(listOf(8, 8, 8, 8), thrown)
    }

    private fun withCastingTime(raw: String?): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = catalog.findRecord(id)?.let { record ->
            if (id != BlueprintId("spell:cure-wounds")) return@let record
            val spell = requireNotNull(record.facts.spell).copy(castingTime = raw)
            record.copy(facts = record.facts.copy(spell = spell))
        }
    }
}
