package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.SpellClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The direct healing boundary must reject the same header drift before action payment, slots or dice. */
internal class ReviewedHealingHeaderAdmissionTest : HealingFixture() {
    private val key = BlueprintId(CampaignSpell.touchHealing.id)
    private val original = requireNotNull(catalog.findRecord(key))
    private val facts = requireNotNull(original.facts.spell)

    @Test
    fun ritualDurationAndExactClassDriftCannotBypassDirectHealing() {
        val classes = requireNotNull(facts.classes)
        val wrong = listOf(
            facts.copy(ritual = true),
            facts.copy(durationText = "1 minute"),
            facts.copy(durationText = null),
            facts.copy(classes = classes - SpellClass.RANGER),
            facts.copy(classes = classes + SpellClass.WIZARD),
        )
        wrong.forEach { assertRejected(original.copy(facts = original.facts.copy(spell = it))) }
    }

    @Test
    fun aMixedEquipmentHeaderCannotBeUsedAsAnOtherwiseValidHealingSpell() {
        val equipment = requireNotNull(catalog.findRecord(BlueprintId("weapon:club"))?.facts?.equipment)
        assertRejected(original.copy(facts = original.facts.copy(equipment = equipment)))
    }

    private fun assertRejected(row: CatalogRecord) {
        val before = state()
        val policy = ReviewedHealing(replacing(row), engine)
        faces.addAll(listOf(1, 1))
        assertThrows(IllegalArgumentException::class.java) { policy.perform(before, order, trigger, before.version, cure) }
        assertEquals(1, before.fighters.getValue(source).resources.getValue(action).left)
        assertEquals(listOf(0, 0), before.fighters.getValue(source).actor.slots.map { it.used.value })
        assertEquals(0L, before.version)
        assertTrue(thrown.isEmpty())
    }

    private fun replacing(row: CatalogRecord): CatalogRepository = object : CatalogRepository by catalog {
        override fun findRecord(id: BlueprintId): CatalogRecord? = if (id == key) row else catalog.findRecord(id)
    }
}
