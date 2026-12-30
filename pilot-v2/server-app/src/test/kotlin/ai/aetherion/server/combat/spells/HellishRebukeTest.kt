package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogFacts
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.Cover
import ai.aetherion.domain.SlotCount
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class HellishRebukeTest : CampaignCastingFixtureTest() {
    private val spell = CampaignSpell.valueOf("HELLISH_REBUKE")

    @Test
    fun checkedWarlockOptionCannotBeCastAsAnOrdinaryAction() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet)
        assertTrue(spell in casting.options(ClassBasis.WARLOCK))
        assertFalse(spell in casting.options(ClassBasis.WIZARD))
        assertFalse(casting.available(spell, sheet, before, target, enemies))
        assertThrows(IllegalArgumentException::class.java) { casting.perform(spell, sheet, before, target, enemies, engine) }
        val key = BlueprintId(spell.id)
        val row = requireNotNull(catalog.findRecord(key))
        val facts = requireNotNull(row.facts.spell)
        val wrong = listOf(
            facts.copy(castingTime = "action"),
            facts.copy(circle = 0),
            facts.copy(components = null),
            facts.copy(castingTime = "1 Reaction, when you fall"),
            facts.copy(castingTime = "bonus-action"),
            facts.copy(ritual = true),
            facts.copy(concentration = true),
        )
        wrong.forEach { changed ->
            val replacement = object : CatalogRepository by catalog {
                override fun findRecord(id: BlueprintId) = if (id ==
                    key
                ) {
                    row.copy(facts = CatalogFacts(spell = changed))
                } else {
                    catalog.findRecord(id)
                }
            }
            assertFalse(spell in CampaignCasting(replacement).options(ClassBasis.WARLOCK))
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun declineClosesOfferWithoutDiceOrAnyResourceAndKeepsCurrentTurn() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet).let { it.copy(order = it.order.advance()) }
        val offer = requireNotNull(casting.rebuke.offer(sheet, before, target, 4))
        val after = casting.rebuke.resolve(sheet, before.copy(rebuke = offer), engine, false)
        assertEquals(before.state, after.state)
        assertEquals(before.order, after.order)
        assertNull(after.rebuke)
        assertNull(after.rebukeResult)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun failedSaveDealsTwoD10FireSpendingOnlyReactionAndOneSlotOutsideOwnTurn() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet, atDistance(60.0)).withPool(sheet, Pool.ACTION, 0).let { it.copy(order = it.order.advance()) }
        val offer = requireNotNull(casting.rebuke.offer(sheet, before, target, 5))
        assertEquals(RebukeOffer(sheet.hero, target, 5, 13), offer)
        faces.addAll(listOf(1, 9, 6))
        val after = casting.rebuke.resolve(sheet, before.copy(rebuke = offer, hit = true, healed = 2), engine, true)
        assertEquals(RebukeResult(target, 13, false, false, 15), after.rebukeResult)
        assertEquals(15, after.damage)
        assertNull(after.hit)
        assertNull(after.healed)
        assertNull(after.rebuke)
        assertEquals(before.order, after.order)
        val hero = after.state.fighters.getValue(sheet.hero)
        assertEquals(0, hero.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, hero.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(0, hero.resources.getValue(reaction).left)
        assertEquals(1, hero.actor.slots.single().used.value)
        assertEquals(setOf(sheet.hero), after.state.slotCasters)
        assertEquals(listOf(20, 10, 10), thrown)
    }

    @Test
    fun successfulDexSaveHalvesOddDamageAndHalfCoverAddsItsActualSaveBonus() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet).let {
            it.copy(state = it.state.copy(lines = mapOf((sheet.hero to target) to SightLine(Cover.HALF, false))))
        }
        faces.addAll(listOf(11, 8, 7))
        val after = resolve(sheet, before)
        assertEquals(RebukeResult(target, 13, true, false, 7), after.rebukeResult)
        assertEquals(23, after.state.fighters.getValue(target).actor.hp.value)
    }

    @Test
    fun paralyzedTargetAutomaticallyFailsDexterityWithoutD20() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet, fighter(target).tweaked(conditions = setOf(Condition.PARALYZED)))
        faces.addAll(listOf(4, 5))
        assertEquals(RebukeResult(target, 13, false, true, 9), resolve(sheet, before).rebukeResult)
        assertEquals(listOf(10, 10), thrown)
    }

    @Test
    fun unavailableDamageSlotsReactionPreparationHandsAndSightNeverRoll() {
        val sheet = caster(ClassBasis.WARLOCK, spell)
        val before = frame(sheet)
        val hero = before.state.fighters.getValue(sheet.hero)
        val exhausted = hero.tweaked(actor = hero.actor.withMagic(slots = hero.actor.slots.map { it.copy(used = SlotCount(1)) }))
        val invalid = listOf(
            before.withUnit(exhausted), before.withPool(sheet, Pool.REACTION, 0),
            before.copy(state = before.state.copy(slotCasters = setOf(sheet.hero))),
            before.withUnit(hero.tweaked(conditions = setOf(Condition.INCAPACITATED))),
            before.withUnit(hero.tweaked(conditions = setOf(Condition.BLINDED))),
            before.copy(state = before.state.copy(lines = emptyMap())),
            before.copy(state = before.state.copy(lines = mapOf((sheet.hero to target) to SightLine(Cover.NONE, true)))),
            frame(sheet, atDistance(65.0)), frame(sheet, fighter(target).tweaked(conditions = setOf(Condition.INVISIBLE))),
        )
        invalid.forEach { assertNull(casting.rebuke.offer(sheet, it, target, 1)) }
        assertNull(casting.rebuke.offer(sheet, before, target, 0))
        assertNull(casting.rebuke.offer(sheet, before, ActorId("missing"), 1))
        assertNull(casting.rebuke.offer(sheet, before, sheet.hero, 1))
        assertNull(casting.rebuke.offer(caster(ClassBasis.WARLOCK, spell, selected = false), before, target, 1))
        val club = HeldWeapon("p1", "item:" + "f".repeat(32), "weapon:club", "STR")
        val full = caster(ClassBasis.WARLOCK, spell, club, shield = true)
        assertNull(casting.rebuke.offer(full, frame(full), target, 1))
        assertTrue(thrown.isEmpty())
    }

    private fun resolve(sheet: CharacterSheet, frame: CampaignBattleFrame): CampaignBattleFrame {
        val offer = casting.rebuke.offer(sheet, frame, target, 1)
        assertNotNull(offer)
        return casting.rebuke.resolve(sheet, frame.copy(rebuke = offer), engine, true)
    }
}
