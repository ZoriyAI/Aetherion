package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Diagnostic tests against 376a861. Expected to be RED. No production override. */
class ConditionGapTest : CombatFixture() {
    @Test
    fun independentSourcesMustRemainDistinguishable() {
        val poison = Effect.ApplyCondition(Condition.POISONED)
        val once = initial().step(poison, trigger)
        val twice = once.step(poison, self)
        assertTrue(once.victim != twice.victim, "Need two distinct instances before one independent duration ends")
    }

    @Test
    fun secondExhaustionLevelChangesMovementAndInitiative() {
        val fatigue = Effect.ApplyCondition(Condition.EXHAUSTION)
        val state = initial().step(fatigue).step(fatigue)
        val entries = listOf(InitiativeEntry(target, 0), InitiativeEntry(source, 0))
        val order = TurnOrder.roll(entries, state) { 10 }
        val turn = if (order.current == target) order else order.advance()
        val distance = turn.startTurn(state, 30.0).victim.movementLeft
        assertEquals(6.0 to 20.0, turn.entries.single { it.actor == target }.total.toDouble() to distance)
    }
}
