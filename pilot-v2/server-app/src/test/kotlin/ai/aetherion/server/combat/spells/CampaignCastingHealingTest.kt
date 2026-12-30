package ai.aetherion.server

import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCastingHealingTest : CampaignCastingFixtureTest() {
    @Test
    fun chosenZeroHpTargetRecoversFromTwoD4AndResetsDeathTrackWhileCasterKeepsActionAndConcentration() {
        val sheet = caster(ClassBasis.BARD, CampaignSpell.valueOf("HEALING_WORD"))
        val down = fighter(target, 0).tweaked(death = DeathTrack(successes = 1, failures = 2))
        val before = frame(sheet, down)
        val caster = before.state.fighters.getValue(sheet.hero)
        val ready = before.withUnit(caster.tweaked(actor = caster.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless")))))
        faces.addAll(listOf(1, 4))
        val after = casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, ready, target, enemies, engine)
        val healed = after.state.fighters.getValue(target)
        val payer = after.state.fighters.getValue(sheet.hero)
        assertEquals(8, healed.actor.hp.value)
        assertEquals(DeathTrack(), healed.death)
        assertFalse(Condition.UNCONSCIOUS in healed.conditions)
        assertTrue(Condition.PRONE in healed.conditions)
        assertEquals(30, payer.actor.hp.value)
        assertEquals(listOf(SpellId("spell:bless")), payer.actor.activeConcentrations)
        assertEquals(1, payer.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(0, payer.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(1, payer.actor.slots.single().used.value)
        assertEquals(setOf(sheet.hero), after.state.slotCasters)
        assertEquals(8, after.healed)
        assertEquals(listOf(4, 4), thrown)
        assertEquals(0, ready.state.fighters.getValue(target).actor.hp.value)
    }

    @Test
    fun wisdomHealingClampsToMaximumAndVerbalOnlyWorksWithShieldAndHeldWeapon() {
        val club = HeldWeapon("p1", "item:" + "e".repeat(32), "weapon:club", "STR")
        val sheet = caster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"), club, shield = true)
        val before = frame(sheet, fighter(target, 29))
        faces.addAll(listOf(4, 4))
        val after = casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, engine)
        assertEquals(30, after.state.fighters.getValue(target).actor.hp.value)
        assertEquals(1, after.healed)
        assertEquals(listOf(4, 4), thrown)
    }

    @Test
    fun negativeAbilityModifierCannotProduceNegativeHealing() {
        val basis = ClassBasis.BARD
        val sheet = characterInput(basis).copy(armor = null, shield = false, charisma = 1)
            .build(
                TrialHero("p1", "Chosen caster", basis, "Any setting"),
                ai.aetherion.rules.HeroArmorTable.load(catalog),
                spells = setOf(CampaignSpell.valueOf("HEALING_WORD")),
            )
        val before = frame(sheet, fighter(target, 0))
        faces.addAll(listOf(1, 1))
        val after = casting.perform(CampaignSpell.valueOf("HEALING_WORD"), sheet, before, target, enemies, engine)
        assertEquals(HitPoints(0), after.state.fighters.getValue(target).actor.hp)
        assertEquals(0, after.healed)
        assertEquals(1, after.state.fighters.getValue(sheet.hero).actor.slots.single().used.value)
    }
}
