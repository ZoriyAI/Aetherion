package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.relocated
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCastingBoltTest : CampaignCastingFixtureTest() {
    @Test
    fun intelligenceRangedSpellAttackDealsOnlyD10FireWithResistanceAndKeepsCasterConcentrationAndSlot() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        val victim = atDistance(
            120.0,
        ).withSituationalModifiers(values = mapOf(ModifierId("fire-resistant") to Modifier.Resistance(DamageType.FIRE)))
        val before = frame(sheet, victim)
        val unit = before.state.fighters.getValue(sheet.hero)
        val ready = before.withUnit(unit.tweaked(actor = unit.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless")))))
        faces.addAll(listOf(11, 9))
        val after = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, ready, target, enemies, engine)
        assertTrue(after.hit == true)
        assertEquals(4, after.damage)
        assertEquals(26, after.state.fighters.getValue(target).actor.hp.value)
        val caster = after.state.fighters.getValue(sheet.hero)
        assertEquals(listOf(SpellId("spell:bless")), caster.actor.activeConcentrations)
        assertEquals(0, caster.actor.slots.single().used.value)
        assertEquals(0, caster.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, caster.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertTrue(after.state.slotCasters.isEmpty())
        assertEquals(listOf(20, 10), thrown)
    }

    @Test
    fun naturalOneMissConsumesNoDamageDiceAndNaturalTwentyDoublesOnlyDamageDice() {
        val sheet = caster(ClassBasis.SORCERER, CampaignSpell.valueOf("FIRE_BOLT"))
        val before = frame(sheet, atDistance(30.0))
        faces.add(1)
        val missed = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, before, target, enemies, engine)
        assertFalse(missed.hit == true)
        assertEquals(0, missed.damage)
        assertNull(missed.state.impact)
        faces.addAll(listOf(20, 2, 7))
        val critical = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, before, target, enemies, engine)
        assertEquals(9, critical.damage)
        assertEquals(listOf(20, 20, 10, 10), thrown)
    }

    @Test
    fun seeingAdjacentEnemyDisadvantagesShotAtDifferentTargetWithoutPersistingModifier() {
        val sheet = caster(ClassBasis.SORCERER, CampaignSpell.valueOf("FIRE_BOLT"))
        val close = fighter(adjacent).relocated(point = Point3(5.0, 0.0, 0.0))
        val before = frame(sheet, atDistance(60.0), close)
        faces.addAll(listOf(20, 1))
        val after = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, before, target, enemies + adjacent, engine)
        assertFalse(after.hit == true)
        assertEquals(listOf(20, 20), thrown)
        assertEquals(before.state.fighters.getValue(sheet.hero).modifiers, after.state.fighters.getValue(sheet.hero).modifiers)
    }

    @Test
    fun damagingAConcentratingTargetOpensTheExistingSaveAndSuccessfulSavePreservesIt() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        val victim = atDistance(30.0)
        val concentrating = victim.tweaked(actor = victim.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless"))))
        val before = frame(sheet, concentrating)
        faces.addAll(listOf(15, 4, 20))
        val hit = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, before, target, enemies, engine)
        assertNotNull(hit.state.awaitingConcentration)
        val saved = engine.concentrationSave(hit.state, target, hit.state.version, 0)
        assertNull(saved.awaitingConcentration)
        assertEquals(listOf(SpellId("spell:bless")), saved.fighters.getValue(target).actor.activeConcentrations)
        assertEquals(listOf(20, 10, 20), thrown)
    }

    @Test
    fun incapacitatedAdjacentEnemyDoesNotDisadvantageShot() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        val inactive = fighter(adjacent).tweaked(conditions = setOf(Condition.INCAPACITATED), point = Point3(5.0, 0.0, 0.0))
        val before = frame(sheet, atDistance(30.0), inactive)
        faces.addAll(listOf(15, 3))
        val after = casting.perform(CampaignSpell.valueOf("FIRE_BOLT"), sheet, before, target, enemies + adjacent, engine)
        assertTrue(after.hit == true)
        assertEquals(listOf(20, 10), thrown)
    }
}
