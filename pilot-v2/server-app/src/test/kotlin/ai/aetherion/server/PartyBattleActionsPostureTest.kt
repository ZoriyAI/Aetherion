package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleActionsPostureTest : PartyBattleActionsFixture() {
    @Test
    fun standPaysHalfArmorAdjustedSpeedAndDoesNotSpendAction() {
        val armored = sheet("p1", ClassBasis.BARD, true, armor = HeroArmor.PLATE)
        val start = frame(armored).withUnit(armored.hero) { it.copy(conditions = setOf(Condition.PRONE), movementLeft = 20.0) }
        assertEquals(10, armored.armorProfile.speedReduction.value)
        val action = actions(armored)
        assertTrue("STAND" in action.legal(start))
        val stood = action.apply(start, "STAND")
        val unit = stood.state.fighters.getValue(armored.hero)
        assertEquals(10.0, unit.movementLeft)
        assertFalse(Condition.PRONE in unit.conditions)
        assertEquals(1, unit.resources.getValue(Resource(Pool.ACTION)).left)
        assertFalse("STAND" in action.legal(stood))
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun dashAfterStandingUsesArmorAdjustedSpeedAndKeepsTheCostOfStanding() {
        val armored = sheet("p1", ClassBasis.BARD, true, armor = HeroArmor.PLATE)
        val base = frame(armored).withUnit(armored.hero) { it.copy(conditions = setOf(Condition.PRONE)) }
        val start = base.copy(state = base.order.startTurn(base.state, 20.0))
        val actions = actions(armored)
        val stood = actions.apply(start, "STAND")
        val dashed = actions.apply(stood, "DASH")
        assertEquals(30.0, dashed.state.fighters.getValue(armored.hero).movementLeft)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun standNeedsHalfSpeedRemainingAndCannotEscapeGrappledOrZeroSpeed() {
        val start = frame().withUnit(caster.hero) { it.copy(conditions = setOf(Condition.PRONE), movementLeft = 14.0) }
        assertFalse("STAND" in actions().legal(start))
        val grappled = start.withUnit(caster.hero) { it.copy(conditions = setOf(Condition.PRONE, Condition.GRAPPLED), movementLeft = 30.0) }
        assertFalse("STAND" in actions().legal(grappled))
        for (key in listOf("STAND", "DASH", "DODGE")) {
            assertFalse(key in actions(speed = 0).legal(start))
            assertFalse(key in actions().legal(grappled))
        }
        val spentAction = start.withUnit(caster.hero) {
            it.copy(movementLeft = 30.0, resources = it.resources + (Resource(Pool.ACTION) to Counter(0, 1)))
        }
        assertTrue("STAND" in actions().legal(spentAction))
    }

    @Test
    fun disengageChargesOnlyCurrentParticipantAndPreservesMovementAndOtherRights() {
        val start = frame().let { it.copy(order = it.order.copy(index = 3)) }
        val result = actions().apply(start, "DISENGAGE")
        val resident = result.state.fighters.getValue(secondResident)
        assertEquals(setOf(secondResident), result.disengaged)
        assertEquals(0, resident.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, resident.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(30.0, resident.movementLeft)
        assertEquals(start.state.fighters.getValue(firstResident), result.state.fighters.getValue(firstResident))
        assertThrows(IllegalArgumentException::class.java) { actions().apply(result, "DISENGAGE") }
        assertEquals(emptyList<Int>(), thrown)
    }
}
