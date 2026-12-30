package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CastingTimeAmount
import ai.aetherion.domain.CastingTimeOption
import ai.aetherion.domain.CastingTimeUnit
import ai.aetherion.domain.ReactionTriggerText
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellCastingPurpose
import ai.aetherion.domain.SpellCastingTimeParser
import ai.aetherion.domain.SpellFacts
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** SRD 5.2.1 pp.104-105,121,153,161; catalog bytes remain unchanged. */
class SpellCastingTimeContractTest {
    private val shieldTrigger = "when you are hit by an attack roll or targeted by the Magic Missile spell"
    private val formats: Map<String, SpellCastTiming> = mapOf(
        "1 Action" to SpellCastTiming.Action,
        "1 Action or Ritual" to SpellCastTiming.Alternatives(
            CastingTimeOption(SpellCastTiming.Action),
            CastingTimeOption(SpellCastTiming.Ritual),
        ),
        "1 Reaction, $shieldTrigger" to SpellCastTiming.Reaction(ReactionTriggerText(shieldTrigger)),
        "10 minutes" to minutes(10),
        "10minutes" to minutes(10),
        "12 hours" to hours(12),
        "1hour" to hours(1),
        "1minute" to minutes(1),
        "24 hours" to hours(24),
        "8 hours" to hours(8),
        "Action (Overgrowth) or 8 hours (Enrichment)" to SpellCastTiming.Alternatives(
            CastingTimeOption(SpellCastTiming.Action, SpellCastingPurpose.OVERGROWTH),
            CastingTimeOption(hours(8), SpellCastingPurpose.ENRICHMENT),
        ),
        "action" to SpellCastTiming.Action,
        "bonus-action" to SpellCastTiming.BonusAction,
        "reaction" to SpellCastTiming.Reaction(null),
    )

    @Test
    fun `all 339 real spells preserve raw text and normalize every one of 14 catalog forms`() = withRealCatalog { source, catalog ->
        assertEquals(339, source.spells.size)
        assertEquals(formats.keys, source.spells.values.map { it.text("casting_time") }.toSet())
        val counts = source.spells.map { (id, row) ->
            val facts = requireNotNull(catalog.findRecord(id)?.facts?.spell)
            val projected = requireNotNull(facts.parsedCastingTime())
            assertEquals(row.text("casting_time"), facts.castingTime, id.raw)
            assertEquals(facts.castingTime, projected.rawText, id.raw)
            assertEquals(formats.getValue(projected.rawText), projected.timing, id.raw)
            projected.timing
        }.groupingBy { it::class }.eachCount()
        assertEquals(255, counts[SpellCastTiming.Action::class])
        assertEquals(23, counts[SpellCastTiming.BonusAction::class])
        assertEquals(4, counts[SpellCastTiming.Reaction::class])
        assertEquals(55, counts[SpellCastTiming.Elapsed::class])
        assertEquals(2, counts[SpellCastTiming.Alternatives::class])
    }

    @Test
    fun `source reaction triggers survive while missing triggers remain unknown`() = withRealCatalog { _, catalog ->
        val shield = requireNotNull(catalog.findRecord(BlueprintId("spell:shield"))?.facts?.spell?.parsedCastingTime())
        assertEquals(SpellCastTiming.Reaction(ReactionTriggerText(shieldTrigger)), shield.timing)
        for (id in listOf("spell:counterspell", "spell:feather-fall", "spell:hellish-rebuke")) {
            val facts = requireNotNull(catalog.findRecord(BlueprintId(id))?.facts?.spell)
            assertEquals(SpellCastTiming.Reaction(null), facts.parsedCastingTime()?.timing)
        }
        val cure = requireNotNull(catalog.findRecord(BlueprintId("spell:cure-wounds"))?.facts?.spell)
        assertEquals(SpellCastTiming.Action, cure.parsedCastingTime()?.timing)
    }

    @Test
    fun `unknown missing and invalid descriptors never acquire an invented time`() {
        assertNull(SpellFacts(1, false, false).parsedCastingTime())
        val invalid = listOf(
            "", "  ", "0 minutes", "-1 hour", "1 round", "6 seconds", "Infinity", "Special", "2 Actions",
            "1 bonus action", "1 Reaction, when ", "Action or 8 hours", "8 hours (unknown)", "999999999999hours",
        )
        for (raw in invalid) {
            assertThrows(IllegalArgumentException::class.java, { SpellCastingTimeParser.parse(raw) }, raw)
        }
        assertThrows(IllegalArgumentException::class.java) { CastingTimeAmount(0) }
        assertThrows(IllegalArgumentException::class.java) { ReactionTriggerText(" ") }
    }

    @Test
    fun `outer whitespace does not change mechanics or the retained source text`() {
        val raw = "  1 Action \n"
        val parsed = SpellCastingTimeParser.parse(raw)
        assertEquals(raw, parsed.rawText)
        assertEquals(SpellCastTiming.Action, parsed.timing)
    }

    private fun minutes(amount: Int) = SpellCastTiming.Elapsed(CastingTimeAmount(amount), CastingTimeUnit.MINUTE)

    private fun hours(amount: Int) = SpellCastTiming.Elapsed(CastingTimeAmount(amount), CastingTimeUnit.HOUR)
}
