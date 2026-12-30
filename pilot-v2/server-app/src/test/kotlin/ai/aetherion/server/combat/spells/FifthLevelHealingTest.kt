package ai.aetherion.server

import ai.aetherion.domain.SlotCount
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Explicit party order round trips cover slot choice, native healing dice, class bonus and resource payment. */
internal class FifthLevelHealingTest : CampaignCastingFixtureTest() {
    @Test
    fun bothHealingSpellsUseOnlyTheExplicitThirdCircleAndTheirOwnActionPool() {
        val sheet = fifthCaster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"), preparedCure = true)
        val profile = CampaignBattleProfile(catalog)
        val actions = PartyBattleActions(mapOf(sheet.hero to sheet), mapOf(sheet.hero to 30), profile, engine)
        for ((key, sides, pool) in listOf(
            Triple("HEALING_WORD:3:second", 4, Pool.BONUS_ACTION),
            Triple("CURE:3:second", 8, Pool.ACTION),
        )) {
            val placed = thirdFrame(sheet).withUnit(fighter(target, 1))
            val before = placed.copy(state = placed.order.startTurn(placed.state, 30.0))
            assertTrue(key in actions.legal(before), key)
            faces.addAll(List(6) { 1 })
            val after = actions.apply(before, key)
            assertEquals(List(6) { sides }, thrown.takeLast(6), key)
            assertEquals(15, after.healed, key)
            val caster = after.state.fighters.getValue(sheet.hero)
            assertEquals(listOf(0, 0, 1), caster.actor.slots.map { it.used.value }, key)
            assertEquals(0, caster.resources.getValue(Resource(pool)).left, key)
            assertEquals(setOf(sheet.hero), after.state.slotCasters, key)
        }
    }

    @Test
    fun exhaustedFirstCircleDoesNotAutoUpcastAndInvalidCircleNeverSpendsOrRolls() {
        val sheet = fifthCaster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"), preparedCure = true)
        val profile = CampaignBattleProfile(catalog)
        val fresh = thirdFrame(sheet)
        val hero = fresh.state.fighters.getValue(sheet.hero)
        val slots = hero.actor.slots.map { if (it.circle.value == 1) it.copy(used = SlotCount(4)) else it }
        val before = fresh.withUnit(hero.tweaked(actor = hero.actor.withMagic(slots = slots)))
        assertFalse(casting.available(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies))
        assertFalse(profile.cure.available(sheet, before, target))
        assertTrue(casting.available(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, 3))
        assertTrue(profile.cure.available(sheet, before, target, 3))
        assertFalse(casting.available(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, 4))
        assertFalse(profile.cure.available(sheet, before, target, 4))
        assertThrows(IllegalArgumentException::class.java) {
            casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, engine)
        }
        assertThrows(IllegalArgumentException::class.java) { profile.cure.perform(sheet, before, engine, target) }
        assertTrue(thrown.isEmpty())
        assertEquals(listOf(4, 0, 0), before.state.fighters.getValue(sheet.hero).actor.slots.map { it.used.value })
    }
}
