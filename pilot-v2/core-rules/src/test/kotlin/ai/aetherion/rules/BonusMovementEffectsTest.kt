package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BonusMovementEffectsTest {
    private val f = DefensiveActionFixture
    private val rogue = BonusMovement.rogue(CharacterLevel(2))
    private val monk = BonusMovement.monk(CharacterLevel(2))

    @Test
    fun ordinaryAndBonusDashStackInEitherOrderAfterMovementAndRetainExactSpentMovement() {
        for (bonusFirst in listOf(false, true)) {
            val moved = f.move(f.state(), 10.0)
            val first = if (bonusFirst) rogue.use(moved, f.hero, 30.0, BonusMotion.CUNNING_DASH) else f.engine().dash(moved, f.self, 30.0)
            val result = if (bonusFirst) f.engine().dash(first, f.self, 30.0) else rogue.use(first, f.hero, 30.0, BonusMotion.CUNNING_DASH)
            assertEquals(80.0, result.fighters.getValue(f.hero).movementLeft)
            assertEquals(TurnMovement(30.0, dashes = 2, spent = 10.0), result.defensiveActions.movement.getValue(f.hero))
            assertEquals(Counter(0, 1), result.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)))
            assertEquals(Counter(0, 1), result.fighters.getValue(f.hero).resources.getValue(Resource(Pool.BONUS_ACTION)))
        }
    }

    @Test
    fun anySpentActionLeavesBonusMovementLegalIncludingAnExhaustedSurge() {
        val spent = f.engine().spendNonMagicAction(f.state(), f.self)
        assertEquals(2, rogue.legal(spent, f.hero, 30.0).size)
        val surged = ActionSurge(CharacterLevel(2)).use(spent, f.hero)
        val exhausted = f.engine().spendNonMagicAction(surged, f.self)
        assertEquals(4, monk.legal(exhausted, f.hero, 30.0).size)
        val used = monk.use(exhausted, f.hero, 30.0, BonusMotion.PATIENT_DEFENSE_FOCUS)
        assertFalse(used.hasSurgeAction(f.hero))
        assertEquals(Counter(0, 1), used.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)))
        assertTrue(used.isDodging(f.hero))
    }

    @Test
    fun paidDefenseSpendsOneFocusAndDodgesUntilNextOwnTurnWithSharedConditionRules() {
        val used = monk.use(f.state(), f.hero, 30.0, BonusMotion.PATIENT_DEFENSE_FOCUS)
        assertEquals(Counter(1, 2), used.fighters.getValue(f.hero).resources.getValue(Resource(Pool.FOCUS)))
        assertEquals(Counter(1, 1), used.fighters.getValue(f.hero).resources.getValue(Resource(Pool.ACTION)))
        assertTrue(used.isDodging(f.hero))
        assertTrue(f.start(used, f.enemy).isDodging(f.hero))
        assertFalse(f.start(f.start(used, f.enemy), f.hero).isDodging(f.hero))
        assertFalse(f.condition(used, Condition.RESTRAINED, true).isDodging(f.hero))
        assertFalse(f.condition(used, Condition.INCAPACITATED, true).isDodging(f.hero))
        val immobile = monk.use(f.condition(f.state(), Condition.RESTRAINED, true), f.hero, 30.0, BonusMotion.PATIENT_DEFENSE_FOCUS)
        assertFalse(immobile.isDodging(f.hero))
    }

    @Test
    fun paidWindDoublesJumpOnlyForThisTurnAndRetainsItThroughResourceAndMovementUpdates() {
        val initial = f.move(f.state(), 5.0)
        val used = monk.use(initial, f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        assertEquals(55.0, used.fighters.getValue(f.hero).movementLeft)
        assertEquals(2, used.jumpMultiplier(f.hero))
        assertEquals(1, used.jumpMultiplier(f.enemy))
        assertFalse(used.isDodging(f.hero))
        val walked = f.move(used, 10.0)
        val dashed = f.engine().dash(walked, f.self, 30.0)
        assertEquals(75.0, dashed.fighters.getValue(f.hero).movementLeft)
        assertEquals(2, dashed.jumpMultiplier(f.hero))
        val enemyTurn = f.start(dashed, f.enemy)
        assertEquals(1, enemyTurn.jumpMultiplier(f.hero))
        assertEquals(1, f.start(enemyTurn, f.hero).jumpMultiplier(f.hero))
    }

    @Test
    fun dashAllowanceReconcilesExhaustionAndLostMovementWithoutGivingItBack() {
        val dashed = monk.use(f.state(), f.hero, 30.0, BonusMotion.STEP_OF_WIND_FOCUS)
        val moved = f.move(dashed, 25.0)
        val exhausted = f.condition(moved, Condition.EXHAUSTION, true)
        assertEquals(25.0, exhausted.fighters.getValue(f.hero).movementLeft)
        assertEquals(2, exhausted.jumpMultiplier(f.hero))
        val restrained = f.condition(exhausted, Condition.RESTRAINED, true)
        assertEquals(0.0, restrained.fighters.getValue(f.hero).movementLeft)
        val freed = f.condition(restrained, Condition.RESTRAINED, false)
        assertEquals(25.0, freed.fighters.getValue(f.hero).movementLeft)
        assertEquals(2, freed.jumpMultiplier(f.hero))
    }
}
