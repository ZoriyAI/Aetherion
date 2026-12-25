package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SourceRuleTest : CombatFixture() {
    @Test
    fun beingUnableToTakeAnActionDoesNotAloneSetSpeedToZero() {
        val step = Effect.MoveActor(Point3(5.0, 0.0, 0.0))
        for (condition in listOf(Condition.INCAPACITATED, Condition.STUNNED)) {
            val state = initial().step(Effect.ApplyCondition(condition))
            assertEquals(25.0, state.step(step, self).victim.movementLeft)
            assertThrows(IllegalArgumentException::class.java) { state.step(Effect.OpenReactionWindow(shot)) }
        }
        for (condition in listOf(
            Condition.PARALYZED,
            Condition.RESTRAINED,
            Condition.PETRIFIED,
            Condition.GRAPPLED,
            Condition.UNCONSCIOUS,
        )) {
            val state = initial().step(Effect.ApplyCondition(condition))
            assertThrows(IllegalArgumentException::class.java) { state.step(step, self) }
        }
    }

    @Test
    fun charmBlocksOnlyItsOwnSource() {
        val other = ActorId("new")
        val base = initial()
        faces.add(16)
        val state = base.copy(fighters = base.fighters + (other to fighter(other)))
            .step(Effect.ApplyCondition(Condition.CHARMED), Trigger(target, source, turn))
        assertThrows(IllegalArgumentException::class.java) { state.step(shot) }
        assertTrue(thrown.isEmpty())
        assertTrue(state.step(shot, Trigger(source, other, turn)).test!!.success)
    }

    @Test
    fun grappleHindersAttackingAnyoneButTheGrappler() {
        val other = ActorId("third")
        val base = initial()
        val held = base.copy(fighters = base.fighters + (other to fighter(other)))
            .step(Effect.ApplyCondition(Condition.GRAPPLED), Trigger(target, source, turn))
        faces.addAll(listOf(12, 15, 5))
        assertEquals(12, held.step(shot).test!!.natural)
        assertEquals(5, held.step(shot, Trigger(source, other, turn)).test!!.natural)
        assertEquals(listOf(20, 20, 20), thrown)
    }
}
