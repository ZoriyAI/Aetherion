package ai.aetherion.server

import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/**
 * Exercises the trusted save-cantrip effect family independently of Wizard spell-list admission.
 * An independently granted cantrip retains its source list; Potent Cantrip itself is not limited to Wizard spells.
 */
internal class CampaignPotentCantripSaveTest : CampaignCastingFixtureTest() {
    private val flame = CampaignSpell.valueOf("SACRED_FLAME")
    private val effects by lazy { CampaignSpellEffects(CampaignCastingTargets(catalog)) }

    @Test
    fun successfulSaveTakesHalfDamageAndKeepsItsSuccessfulSaveProjection() {
        val sheet = thirdCaster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        faces.addAll(listOf(20, 7))
        val after = effects.perform(flame, sheet, before, castTrigger(sheet), enemies, engine, SpellCircle(1))
        assertEquals(true, after.spellSave?.success)
        assertEquals(3, after.damage)
        assertEquals(27, after.state.fighters.getValue(target).actor.hp.value)
        assertNull(after.hit)
        assertNull(after.state.test)
        assertEquals(listOf(20, 8), thrown)
    }

    @Test
    fun failedSaveStillDealsFullDamageAndAnotherCasterKeepsZeroOnSuccessfulSave() {
        val sheet = thirdCaster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        faces.addAll(listOf(1, 7))
        val failed = effects.perform(flame, sheet, thirdFrame(sheet), castTrigger(sheet), enemies, engine, SpellCircle(1))
        assertEquals(false, failed.spellSave?.success)
        assertEquals(7, failed.damage)
        val cleric = thirdCaster(ClassBasis.CLERIC, flame)
        faces.add(20)
        val saved = casting.perform(flame, cleric, thirdFrame(cleric), target, enemies, engine)
        assertEquals(0, saved.damage)
        assertNull(saved.state.impact)
        assertEquals(listOf(20, 8, 20), thrown)
    }

    @Test
    fun laterMissReplacesThePriorDamageInsteadOfApplyingItTwice() {
        val frost = CampaignSpell.valueOf("RAY_OF_FROST")
        val sheet = thirdCaster(ClassBasis.WIZARD, frost)
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        faces.addAll(listOf(1, 7, 1, 5))
        val first = casting.perform(frost, sheet, before, target, enemies, engine)
        val second = casting.perform(frost, sheet, first.withPool(sheet, Pool.ACTION, 1), target, enemies, engine)
        assertEquals(3, first.damage)
        assertEquals(2, second.damage)
        assertEquals(25, second.state.fighters.getValue(target).actor.hp.value)
        assertEquals(listOf(20, 8, 20, 8), thrown)
    }

    private fun castTrigger(sheet: CharacterSheet) = ai.aetherion.rules.Trigger(sheet.hero, target, turn)
}
