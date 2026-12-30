package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.walkingSpeed
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** SRD 5.2.1 p82: an earned Evoker's missed cantrip deals half damage without becoming a hit or granting its rider. */
internal class CampaignPotentCantripTest : CampaignCastingFixtureTest() {
    private val frost = CampaignSpell.valueOf("RAY_OF_FROST")

    @Test
    fun thirdLevelNaturalOneDealsHalfDamageWithoutSlowOrAnotherPayment() {
        val sheet = thirdCaster(ClassBasis.WIZARD, frost)
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        faces.addAll(listOf(1, 7))
        val after = casting.perform(frost, sheet, before, target, enemies, engine)
        assertEquals(3, after.damage)
        assertEquals(false, after.hit)
        assertEquals(27, after.state.fighters.getValue(target).actor.hp.value)
        assertEquals(30.0, after.state.walkingSpeed(target, 30.0))
        assertEquals(0, after.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(before.state.fighters.getValue(sheet.hero).actor.slots, after.state.fighters.getValue(sheet.hero).actor.slots)
        assertEquals(listOf(20, 8), thrown)
        assertNull(after.state.test)
        assertFalse(after.state.spellRiders.any { it.target == target })
        assertEquals(30, before.state.fighters.getValue(target).actor.hp.value)
    }

    @Test
    fun fifthLevelDamageIsHalvedBeforeResistanceAndVulnerabilityExactlyOnce() {
        val sheet = fifthCaster(ClassBasis.WIZARD, frost)
        val recipient = atDistance(30.0).withSituationalModifiers(
            mapOf(
                ModifierId("resistance") to Modifier.Resistance(DamageType.COLD),
                ModifierId("vulnerability") to Modifier.Vulnerability(DamageType.COLD),
            ),
        )
        faces.addAll(listOf(1, 3, 4))
        val after = casting.perform(frost, sheet, thirdFrame(sheet).withUnit(recipient), target, enemies, engine)
        assertEquals(2, after.damage)
        assertEquals(7, after.state.impact?.rolled)
        assertEquals(3, after.state.impact?.afterReduction)
        assertEquals(1, after.state.impact?.afterResistance)
        assertEquals(false, after.hit)
        assertEquals(listOf(20, 8, 8), thrown)
        assertEquals(30.0, after.state.walkingSpeed(target, 30.0))
    }

    @Test
    fun missedCantripDamageStillCreatesTheSharedConcentrationDecision() {
        val sheet = thirdCaster(ClassBasis.WIZARD, frost)
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        val concentrating = engine.apply(before.state, Trigger(target, target, turn), Effect.StartConcentration(SpellId("ward")))
        faces.addAll(listOf(1, 7))
        val after = casting.perform(frost, sheet, before.copy(state = concentrating), target, enemies, engine)
        assertEquals(3, after.damage)
        assertNotNull(after.state.awaitingConcentration)
        assertEquals(10, after.state.impact?.concentrationDc?.value)
        assertEquals(listOf(20, 8), thrown)
    }

    @Test
    fun damageOneRoundsToZeroAndCannotReuseThePreviousImpact() {
        val sheet = thirdCaster(ClassBasis.WIZARD, frost)
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        val prior = engine.apply(before.state, Trigger(sheet.hero, target, turn), damage(5))
        faces.addAll(listOf(1, 1))
        val after = casting.perform(frost, sheet, before.copy(state = prior), target, enemies, engine)
        assertEquals(0, after.damage)
        assertEquals(25, after.state.fighters.getValue(target).actor.hp.value)
        assertEquals(1, after.state.impact?.rolled)
        assertNull(after.state.awaitingConcentration)
        assertEquals(listOf(20, 8), thrown)
    }

    @Test
    fun firstLevelWizardAndThirdLevelSorcererStillMissWithoutDamageDice() {
        val sheets = listOf(caster(ClassBasis.WIZARD, frost), thirdCaster(ClassBasis.SORCERER, frost))
        for (sheet in sheets) {
            faces.add(1)
            val after = casting.perform(frost, sheet, thirdFrame(sheet).withUnit(atDistance(30.0)), target, enemies, engine)
            assertEquals(0, after.damage)
            assertEquals(false, after.hit)
            assertNull(after.state.impact)
        }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun evokerHitAndCriticalRetainNormalDamageDiceAndHitRider() {
        val sheet = thirdCaster(ClassBasis.WIZARD, frost)
        for ((rolls, expected) in listOf(listOf(15, 7) to 7, listOf(20, 3, 4) to 7)) {
            faces.addAll(rolls)
            val after = casting.perform(frost, sheet, thirdFrame(sheet).withUnit(atDistance(30.0)), target, enemies, engine)
            assertEquals(expected, after.damage)
            assertEquals(true, after.hit)
            assertEquals(20.0, after.state.walkingSpeed(target, 30.0))
        }
        assertEquals(listOf(20, 8, 20, 8, 8), thrown)
    }
}
