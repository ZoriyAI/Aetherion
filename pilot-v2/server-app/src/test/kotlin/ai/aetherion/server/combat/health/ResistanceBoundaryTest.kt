package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.useLegendaryResistance
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class ResistanceBoundaryTest : CombatFixture() {
    private val dragon = CreatureState(requireNotNull(catalog.findRecord(BlueprintId("monster:adult-red-dragon"))?.facts?.monster))
    private val save = Effect.SavingThrow(0, DifficultyClass(18), SaveAbility.WIS)

    @Test
    fun startingAnotherTurnClosesTheDecisionEvenIfNoEffectHasRun() {
        faces.add(2)
        val failed = initial(fighter(target).tweaked(creature = dragon)).step(save)
        val next = TurnOrder(listOf(InitiativeRoll(source, 10, 10))).startTurn(failed, 30.0)
        assertThrows<IllegalArgumentException> { next.useLegendaryResistance(target, next.version) }
        assertEquals(3, next.victim.creature?.resistanceLeft)
    }

    @Test
    fun independentPushClosesAnOlderSaveWithoutSpendingResistanceOrMovement() {
        faces.add(2)
        val failed = initial(fighter(target).tweaked(creature = dragon)).step(save)
        assertFalse(requireNotNull(failed.test).success)
        val destination = Point3(5.0, 0.0, 0.0)
        val pushed = failed.step(Effect.ForcedMovement(destination, Feet(5)))
        assertEquals(destination, pushed.victim.point)
        assertEquals(failed.victim.movementLeft, pushed.victim.movementLeft)
        assertThrows<IllegalArgumentException> { pushed.useLegendaryResistance(target, pushed.version) }
        assertEquals(3, pushed.victim.creature?.resistanceLeft)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun saveInsideAcceptedReactionAllowsItsOwnImmediateDecision() {
        faces.add(2)
        val start = initial(attacker = fighter(source).tweaked(creature = dragon))
        val pending = start.step(Effect.OpenReactionWindow(save, againstProvoker = true))
        val result = engine.respond(pending, target, pending.version, true)
        assertFalse(requireNotNull(result.test).success)
        assertThrows<IllegalArgumentException> { result.useLegendaryResistance(target, result.version) }
        val resisted = result.useLegendaryResistance(source, result.version)
        assertTrue(requireNotNull(resisted.test).success)
        assertEquals(2, resisted.fighters.getValue(source).creature?.resistanceLeft)
        assertThrows<IllegalArgumentException> { resisted.useLegendaryResistance(source, resisted.version) }
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun immunityBlocksAnExistingHoldButMovingBeyondItsReachEndsIt() {
        val held = initial().step(Effect.ApplyCondition(Condition.GRAPPLED))
        val shadow = held.step(Effect.TransformEntity(BlueprintId("monster:shadow")))
        val back = shadow.step(Effect.TransformEntity(null))
        val move = Effect.MoveActor(Point3(10.0, 0.0, 0.0))
        assertThrows<IllegalArgumentException> { back.step(move) }
        val moved = shadow.step(move).step(Effect.TransformEntity(null))
        assertFalse(Condition.GRAPPLED in moved.victim.conditions)
        assertEquals(20.0, moved.victim.movementLeft)
    }
}
