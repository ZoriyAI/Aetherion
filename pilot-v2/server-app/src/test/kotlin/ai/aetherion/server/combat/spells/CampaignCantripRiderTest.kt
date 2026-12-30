package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.canMakeOpportunityAttack
import ai.aetherion.rules.walkingSpeed
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Hit-only SRD 5.2.1 riders expire on their own participant clocks without mutating the original state. */
internal class CampaignCantripRiderTest : CampaignCastingFixtureTest() {
    @Test
    fun elementalImmunityDoesNotCancelEitherHitRider() {
        val cases = mapOf(
            CampaignSpell.valueOf("RAY_OF_FROST") to DamageType.COLD,
            CampaignSpell.valueOf("SHOCKING_GRASP") to DamageType.LIGHTNING,
        )
        for ((spell, type) in cases) {
            val sheet = caster(ClassBasis.WIZARD, spell)
            val victim = atDistance(if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 30.0 else 5.0)
                .withSituationalModifiers(values = mapOf(ModifierId("element-immunity") to Modifier.Immune(type)))
            faces.addAll(listOf(15, 4))
            val result = casting.perform(spell, sheet, frame(sheet, victim), target, enemies, engine)
            assertEquals(true, result.hit)
            assertEquals(0, result.damage)
            assertEquals(30, result.state.fighters.getValue(target).actor.hp.value)
            if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) {
                assertEquals(20.0, result.state.walkingSpeed(target, 30.0))
            } else {
                assertFalse(result.state.canMakeOpportunityAttack(target))
            }
        }
        assertEquals(listOf(20, 8, 20, 8), thrown)
    }

    @Test
    fun fifthLevelCriticalDoublesTheTwoDamageDiceWithoutAddingAbilityOrSlotCost() {
        for (spell in listOf(CampaignSpell.valueOf("RAY_OF_FROST"), CampaignSpell.valueOf("SHOCKING_GRASP"))) {
            val sheet = fifthCaster(ClassBasis.WIZARD, spell)
            val before = thirdFrame(sheet).withUnit(atDistance(if (spell == CampaignSpell.valueOf("RAY_OF_FROST")) 30.0 else 5.0))
            faces.addAll(listOf(20, 1, 2, 3, 4))
            val result = casting.perform(spell, sheet, before, target, enemies, engine)
            assertEquals(true, result.hit)
            assertEquals(10, result.damage)
            assertEquals(before.state.fighters.getValue(sheet.hero).actor.slots, result.state.fighters.getValue(sheet.hero).actor.slots)
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        }
        assertEquals(listOf(20, 8, 8, 8, 8, 20, 8, 8, 8, 8), thrown)
    }

    @Test
    fun rayOfFrostSlowSurvivesVictimsTurnAndEndsAtStartOfCastersNextTurn() {
        val spell = CampaignSpell.valueOf("RAY_OF_FROST")
        val sheet = caster(ClassBasis.WIZARD, spell)
        val initial = frame(sheet, atDistance(60.0))
        val before = initial.copy(state = initial.order.startTurn(initial.state, 30.0))
        faces.addAll(listOf(15, 4))
        val result = casting.perform(spell, sheet, before, target, enemies, engine)
        assertEquals(20.0, result.state.walkingSpeed(target, 30.0))
        assertEquals(0.0, result.state.walkingSpeed(target, 5.0))
        assertEquals(30.0, result.state.walkingSpeed(sheet.hero, 30.0))
        val victimsOrder = result.order.advance()
        val victimsTurn = victimsOrder.startTurn(result.state, 30.0)
        assertEquals(20.0, victimsTurn.walkingSpeed(target, 30.0))
        assertEquals(20.0, victimsTurn.fighters.getValue(target).movementLeft)
        val castersTurn = victimsOrder.advance().startTurn(victimsTurn, 30.0)
        assertEquals(30.0, castersTurn.walkingSpeed(target, 30.0))
        assertEquals(30.0, before.state.walkingSpeed(target, 30.0))
    }

    @Test
    fun shockingGraspBlocksOnlyOpportunityAttacksAndExpiresAtStartOfTargetsNextTurn() {
        val spell = CampaignSpell.valueOf("SHOCKING_GRASP")
        val sheet = caster(ClassBasis.WIZARD, spell)
        val initial = frame(sheet, atDistance(5.0))
        val before = initial.copy(state = initial.order.startTurn(initial.state, 30.0))
        faces.addAll(listOf(15, 4))
        val result = casting.perform(spell, sheet, before, target, enemies, engine)
        assertFalse(result.state.canMakeOpportunityAttack(target))
        assertTrue(result.state.canMakeOpportunityAttack(sheet.hero))
        assertEquals(1, result.state.fighters.getValue(target).resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(30.0, result.state.walkingSpeed(target, 30.0))
        val restored = result.order.advance().startTurn(result.state, 30.0)
        assertTrue(restored.canMakeOpportunityAttack(target))
        assertTrue(before.state.canMakeOpportunityAttack(target))
    }
}
