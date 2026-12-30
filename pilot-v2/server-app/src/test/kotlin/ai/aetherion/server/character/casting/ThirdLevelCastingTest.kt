package ai.aetherion.server

import ai.aetherion.domain.SlotCount
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ThirdLevelCastingTest : CampaignCastingFixtureTest() {
    @Test
    fun confirmedWarlockRebukeSpendsTheOnlyPactCircleAndDealsThreeD10() {
        val sheet = thirdCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("HELLISH_REBUKE"))
        val before = thirdFrame(sheet).let { it.copy(order = it.order.advance()) }
        val offer = requireNotNull(casting.rebuke.offer(sheet, before, target, 4))
        faces.addAll(listOf(1, 9, 6, 5))
        val after = casting.rebuke.resolve(sheet, before.copy(rebuke = offer), engine, true)
        val hero = after.state.fighters.getValue(sheet.hero)
        assertEquals(20, after.rebukeResult?.damage)
        assertEquals(listOf(20, 10, 10, 10), thrown)
        assertEquals(2, hero.actor.slots.single().circle.value)
        assertEquals(1, hero.actor.slots.single().used.value)
        assertEquals(0, hero.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(1, hero.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(setOf(sheet.hero), after.state.slotCasters)
        assertEquals(before.order, after.order)
        val runtime = ActorRuntimeState.fresh(sheet).update(hero)
        assertEquals(2, runtime.slots.single().shortRestRecovery)
        assertEquals(1, runtime.slots.single().used)
        assertNull(casting.rebuke.offer(sheet, after, target, 4))
    }

    @Test
    fun declinedOrStalePactReactionDoesNotConsumeAnythingOrRoll() {
        val sheet = thirdCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("HELLISH_REBUKE"))
        val before = thirdFrame(sheet)
        val offer = requireNotNull(casting.rebuke.offer(sheet, before, target, 4))
        val declined = casting.rebuke.resolve(sheet, before.copy(rebuke = offer), engine, false)
        assertEquals(before.state, declined.state)
        val hero = before.state.fighters.getValue(sheet.hero)
        val spent = hero.actor.slots.map { it.copy(used = it.max) }
        val exhausted = before.withUnit(hero.tweaked(actor = hero.actor.withMagic(slots = spent)))
        assertNull(casting.rebuke.offer(sheet, exhausted, target, 4))
        assertThrows(IllegalArgumentException::class.java) {
            casting.rebuke.resolve(sheet, exhausted.copy(rebuke = offer), engine, true)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun magicMissileUsesOnlyTheExplicitlySelectedSlotAndRejectsSpentCircleWithoutUpcasting() {
        val sheet = thirdCaster(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val before = thirdFrame(sheet)
        val key = "MAGIC_MISSILE:2:second,second,second,second"
        assertTrue(key in casting.missiles.orders(sheet, before, enemies))
        assertTrue("MAGIC_MISSILE:1:second,second,second" in casting.missiles.orders(sheet, before, enemies))
        faces.addAll(listOf(1, 2, 3, 4))
        val after = casting.missiles.perform(sheet, before, enemies, key, engine)
        val slots = after.state.fighters.getValue(sheet.hero).actor.slots
        assertEquals(listOf(0, 1), slots.map { it.used.value })
        assertEquals(14, after.damage)
        val hero = before.state.fighters.getValue(sheet.hero)
        val spentFirst = hero.actor.slots.map { if (it.circle.value == 1) it.copy(used = SlotCount(4)) else it }
        val ready = before.withUnit(hero.tweaked(actor = hero.actor.withMagic(slots = spentFirst)))
        val thrownBefore = thrown.toList()
        assertThrows(IllegalArgumentException::class.java) {
            casting.missiles.perform(sheet, ready, enemies, "MAGIC_MISSILE:1:second,second,second", engine)
        }
        assertEquals(thrownBefore, thrown)
        assertEquals(0, ready.state.fighters.getValue(sheet.hero).actor.slots.last().used.value)
    }

    @Test
    fun healingWordNeverSubstitutesASecondCircleWhenTheFirstIsSpent() {
        val sheet = thirdCaster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"))
        val before = thirdFrame(sheet)
        assertTrue(casting.available(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, sheet.hero, enemies, 2))
        val hero = before.state.fighters.getValue(sheet.hero)
        val spentFirst = hero.actor.slots.map { if (it.circle.value == 1) it.copy(used = it.max) else it }
        val exhausted = before.withUnit(hero.tweaked(actor = hero.actor.withMagic(slots = spentFirst)))
        assertFalse(casting.available(CampaignSpell.valueOf("HEALING_WORD"), sheet, exhausted, sheet.hero, enemies))
        assertThrows(IllegalArgumentException::class.java) {
            casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, exhausted, sheet.hero, enemies, engine)
        }
        assertTrue(thrown.isEmpty())
    }
}
