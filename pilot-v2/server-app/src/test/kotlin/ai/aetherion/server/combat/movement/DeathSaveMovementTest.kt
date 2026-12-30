package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.canStand
import ai.aetherion.rules.walkingSpeed
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Both battle adapters must retain core-rules movement accounting after the same reachable death-save transition. */
internal class DeathSaveMovementTest : DeathSaveMovementFixture() {
    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun naturalTwentyRestoresTrackedMovementAndStandingThenDashKeepSpentDistance(party: Boolean) {
        val due = fallen(party)
        val allowance = due.state.defensiveActions.movement.getValue(sheet.hero)
        assertEquals(30.0, allowance.baseSpeed)
        assertEquals(0.0, due.state.fighters.getValue(sheet.hero).movementLeft)
        assertTrue(due.deathSaveDue)
        val alive = save(due, party, 20)
        val unit = alive.state.fighters.getValue(sheet.hero)
        assertEquals(1, unit.actor.hp.value)
        assertEquals(30.0, unit.movementLeft)
        assertTrue(Condition.PRONE in unit.conditions)
        assertFalse(Condition.UNCONSCIOUS in unit.conditions)
        assertFalse(alive.deathSaveDue)
        assertEquals(due.order, alive.order)
        assertEquals(due.state.fighters.getValue(sheet.hero).resources, unit.resources)
        assertEquals(allowance, alive.state.defensiveActions.movement.getValue(sheet.hero))
        val upright = act(alive, party, BattleOrder.STAND)
        assertEquals(15.0, upright.state.fighters.getValue(sheet.hero).movementLeft)
        val dashed = act(upright, party, BattleOrder.DASH)
        assertEquals(45.0, dashed.state.fighters.getValue(sheet.hero).movementLeft)
        assertEquals(15.0, dashed.state.defensiveActions.movement.getValue(sheet.hero).spent)
        assertEquals(1, dashed.state.defensiveActions.movement.getValue(sheet.hero).dashes)
        assertEquals(listOf(20), thrown)
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun naturalTwentyCannotRestoreMovementWhileRestrained(party: Boolean) {
        val due = fallen(party, conditions = setOf(Condition.RESTRAINED))
        assertEquals(30.0, due.state.defensiveActions.movement.getValue(sheet.hero).baseSpeed)
        val alive = save(due, party, 20)
        val unit = alive.state.fighters.getValue(sheet.hero)
        assertEquals(1, unit.actor.hp.value)
        assertTrue(Condition.RESTRAINED in unit.conditions)
        assertEquals(0.0, alive.state.walkingSpeed(sheet.hero, 30.0))
        assertEquals(0.0, unit.movementLeft)
        assertFalse(alive.state.canStand(sheet.hero, 30.0))
        assertEquals(due.state.defensiveActions, alive.state.defensiveActions)
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun naturalTwentyUsesArmorSlowAndExhaustionWithoutLosingSubsequentCosts(party: Boolean) {
        val due = fallen(party, armored, setOf(Condition.EXHAUSTION), slow = true)
        assertEquals(20.0, due.state.defensiveActions.movement.getValue(armored.hero).baseSpeed)
        val alive = save(due, party, 20, armored)
        assertEquals(5.0, alive.state.walkingSpeed(armored.hero, 20.0))
        assertEquals(5.0, alive.state.fighters.getValue(armored.hero).movementLeft)
        val upright = act(alive, party, BattleOrder.STAND, armored)
        assertEquals(3.0, upright.state.fighters.getValue(armored.hero).movementLeft)
        val dashed = act(upright, party, BattleOrder.DASH, armored)
        assertEquals(8.0, dashed.state.fighters.getValue(armored.hero).movementLeft)
        assertEquals(2.0, dashed.state.defensiveActions.movement.getValue(armored.hero).spent)
        assertEquals(listOf(20), thrown)
    }

    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun ordinarySuccessKeepsZeroHpZeroMovementAndTheExistingTurn(party: Boolean) {
        val due = fallen(party)
        val saved = save(due, party, 10)
        val unit = saved.state.fighters.getValue(sheet.hero)
        assertEquals(0, unit.actor.hp.value)
        assertEquals(1, unit.death.successes)
        assertEquals(0.0, unit.movementLeft)
        assertTrue(Condition.UNCONSCIOUS in unit.conditions)
        assertFalse(saved.deathSaveDue)
        assertEquals(due.order, saved.order)
        assertEquals(due.state.defensiveActions, saved.state.defensiveActions)
        assertEquals(listOf(20), thrown)
    }
}
