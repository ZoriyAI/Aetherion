package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.canMakeOpportunityAttack
import ai.aetherion.rules.relocated
import ai.aetherion.rules.walkingSpeed
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** SRD 5.2.1 pp.157,162: real catalog, casting admission and engine rolls; fixtures never resolve rules. */
internal class CampaignCastingElementalCantripTest : CampaignCastingFixtureTest() {
    private val spells = listOf(CampaignSpell.valueOf("RAY_OF_FROST"), CampaignSpell.valueOf("SHOCKING_GRASP"))

    @Test
    fun exactReachIsLegalAndBeyondReachRejectsBeforeActionPaymentOrDice() {
        for (spell in spells) {
            val sheet = caster(ClassBasis.WIZARD, spell)
            val reach = if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 60.0 else 5.0
            assertTrue(casting.available(spell, sheet, frame(sheet, atDistance(reach)), target, enemies))
            val outside = frame(sheet, atDistance(reach + 0.01))
            assertFalse(casting.available(spell, sheet, outside, target, enemies))
            assertThrows(IllegalArgumentException::class.java) { casting.perform(spell, sheet, outside, target, enemies, engine) }
            assertEquals(1, outside.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun naturalOneMissesWithoutDamageDiceOrEitherRiderAndStillPaysOneAction() {
        for (spell in spells) {
            val sheet = caster(ClassBasis.SORCERER, spell)
            val before = frame(sheet, atDistance(if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 30.0 else 5.0))
            faces.add(1)
            val result = casting.perform(spell, sheet, before, target, enemies, engine)
            assertEquals(false, result.hit)
            assertEquals(0, result.damage)
            assertNull(result.state.impact)
            assertEquals(30.0, result.state.walkingSpeed(target, 30.0))
            assertTrue(result.state.canMakeOpportunityAttack(target))
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun criticalDoublesOnlyTheD8DamageDiceForBothAttackModes() {
        for (spell in spells) {
            val sheet = caster(ClassBasis.SORCERER, spell)
            val before = frame(sheet, atDistance(if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 30.0 else 5.0))
            faces.addAll(listOf(20, 2, 7))
            val result = casting.perform(spell, sheet, before, target, enemies, engine)
            assertEquals(true, result.hit)
            assertEquals(9, result.damage)
            assertEquals(21, result.state.fighters.getValue(target).actor.hp.value)
            assertNull(result.pendingBeams)
        }
        assertEquals(listOf(20, 8, 8, 20, 8, 8), thrown)
    }

    @Test
    fun coldAndLightningResistanceUseTheirOwnTypesAndCantripKeepsAllSlotsAndConcentration() {
        for ((spell, type) in spells.zip(listOf(DamageType.COLD, DamageType.LIGHTNING))) {
            val sheet = caster(ClassBasis.WIZARD, spell)
            val victim = atDistance(if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 30.0 else 5.0)
                .withSituationalModifiers(values = mapOf(ModifierId("element-resistance") to Modifier.Resistance(type)))
            val initial = frame(sheet, victim)
            val unit = initial.state.fighters.getValue(sheet.hero)
            val before = initial.withUnit(unit.tweaked(actor = unit.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless")))))
                .let { it.copy(state = it.state.copy(slotCasters = setOf(sheet.hero))) }
            faces.addAll(listOf(15, 7))
            val result = casting.perform(spell, sheet, before, target, enemies, engine)
            val caster = result.state.fighters.getValue(sheet.hero)
            assertEquals(3, result.damage)
            assertEquals(before.state.fighters.getValue(sheet.hero).actor, caster.actor)
            assertEquals(0, caster.resources.getValue(Resource(Pool.ACTION)).left)
            assertEquals(1, caster.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
            assertEquals(1, caster.resources.getValue(Resource(Pool.REACTION)).left)
            assertEquals(setOf(sheet.hero), result.state.slotCasters)
            assertFalse(casting.available(spell, sheet, result, target, enemies))
        }
        assertEquals(listOf(20, 8, 20, 8), thrown)
    }

    @Test
    fun nearbyEnemyDisadvantagesFrostButNeverTurnsMeleeGraspIntoARangedAttack() {
        val frost = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("RAY_OF_FROST"))
        val nearby = fighter(adjacent).relocated(point = atDistance(5.0).point)
        val before = frame(frost, atDistance(30.0), nearby)
        faces.addAll(listOf(20, 1))
        val shot = casting.perform(CampaignSpell.valueOf("RAY_OF_FROST"), frost, before, target, enemies + adjacent, engine)
        assertEquals(false, shot.hit)
        assertEquals(30.0, shot.state.walkingSpeed(target, 30.0))
        val grasp = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("SHOCKING_GRASP"))
        val touching = frame(grasp, atDistance(5.0), nearby)
        faces.addAll(listOf(15, 3))
        val touch = casting.perform(CampaignSpell.valueOf("SHOCKING_GRASP"), grasp, touching, target, enemies + adjacent, engine)
        assertEquals(true, touch.hit)
        assertEquals(3, touch.damage)
        assertEquals(listOf(20, 20, 20, 8), thrown)
        assertEquals(touching.state.fighters.getValue(grasp.hero).modifiers, touch.state.fighters.getValue(grasp.hero).modifiers)
    }

    @Test
    fun proneTargetDisadvantagesDistantFrostAndAdvantagesTouchGrasp() {
        val frost = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("RAY_OF_FROST"))
        val distant = frame(frost, atDistance(30.0).tweaked(conditions = setOf(Condition.PRONE)))
        faces.addAll(listOf(20, 1))
        val shot = casting.perform(CampaignSpell.valueOf("RAY_OF_FROST"), frost, distant, target, enemies, engine)
        assertEquals(false, shot.hit)
        val grasp = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("SHOCKING_GRASP"))
        val touching = frame(grasp, atDistance(5.0).tweaked(conditions = setOf(Condition.PRONE)))
        faces.addAll(listOf(1, 15, 5))
        val touch = casting.perform(CampaignSpell.valueOf("SHOCKING_GRASP"), grasp, touching, target, enemies, engine)
        assertEquals(true, touch.hit)
        assertEquals(5, touch.damage)
        assertEquals(listOf(20, 20, 20, 20, 8), thrown)
    }
}
