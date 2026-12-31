package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Travel
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageTest : CombatFixture() {
    private val motion = PassageEngine(engine)
    private val option = MeleeOption(source, Feet(5), SightLine(Cover.NONE, false), 5, weapon, 3)
    private val step = PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(option))
    private val order = Passage(target, turn, Travel.Walk, listOf(step))
    private val grid = initial(fighter(target).relocated(point = Point3(5.0, 0.0, 0.0))).copy(metric = DistanceMetric.TACTICAL_GRID_5FT)
    private val defender = Trigger(source, source, turn)

    @Test
    fun fearRejectsReturningTowardSourceBeforeOfferingFirstReaction() {
        val afraid = grid.step(Effect.ApplyCondition(Condition.FRIGHTENED))
        val back = step.copy(to = grid.victim.point, options = emptyList())
        for (travel in listOf(Travel.Walk, Travel.UsingReaction(Feet(10)))) {
            val route = order.copy(travel = travel, steps = listOf(step, back))
            assertThrows(IllegalArgumentException::class.java) { motion.begin(afraid, route) }
            assertEquals(source, motion.begin(afraid, route.copy(steps = listOf(step))).waitingFor)
        }
    }

    @Test
    fun walkPushTeleportDisengageAndCompulsionHaveDifferentCosts() {
        val walk = motion.begin(grid, order)
        assertEquals(source, walk.waitingFor)
        assertEquals(30.0, walk.state.victim.movementLeft)
        for (travel in listOf(Travel.Displacement(Feet(5)), Travel.Teleport)) {
            val moved = motion.begin(grid, order.copy(travel = travel))
            assertTrue(moved.completed)
            assertEquals(30.0, moved.state.victim.movementLeft)
            assertNull(moved.waitingFor)
        }
        assertEquals(25.0, motion.begin(grid, order.copy(disengaged = true)).state.victim.movementLeft)
        val forced = order.copy(travel = Travel.UsingReaction(Feet(5)))
        val pending = motion.begin(grid, forced)
        assertEquals(source, pending.waitingFor)
        assertEquals(0, pending.state.victim.resources.getValue(reaction).left)
        val moved = motion.answer(pending, source, pending.state.version, false)
        assertEquals(30.0, moved.state.victim.movementLeft)
        assertEquals(step.to, moved.state.victim.point)
        val empty = grid.step(Effect.SpendResource(reaction), self)
        assertTrue(motion.begin(empty, forced).stopped)
        assertEquals(source, motion.begin(empty, order).waitingFor)
        assertTrue(motion.begin(grid.step(Effect.SpendResource(reaction), defender), forced).completed)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun reachAndVisibilityEvaluatedBeforeEachStepIncludingReturnPath() {
        val long = step.copy(options = listOf(option.copy(reach = Feet(10))))
        assertTrue(motion.begin(grid, order.copy(steps = listOf(long))).completed)
        val next = long.copy(to = Point3(15.0, 0.0, 0.0), difficult = true)
        val paused = motion.begin(grid, order.copy(steps = listOf(long, next, long)))
        assertEquals(1, paused.cursor)
        assertEquals(long.to, paused.state.victim.point)
        assertEquals(25.0, paused.state.victim.movementLeft)
        val resume = motion.answer(paused, source, paused.state.version, false)
        assertEquals(10.0, resume.state.victim.movementLeft)
        assertEquals(long.to, resume.state.victim.point)
        val blind = grid.step(Effect.ApplyCondition(Condition.BLINDED), defender)
        assertTrue(motion.begin(blind, order).completed)
        assertTrue(motion.begin(grid.step(Effect.ApplyCondition(Condition.INVISIBLE)), order).completed)
        for (path in listOf(SightLine(Cover.TOTAL, false), SightLine(Cover.NONE, true))) {
            val unseen = step.copy(options = listOf(option.copy(sight = path)))
            assertTrue(motion.begin(grid, order.copy(steps = listOf(unseen))).completed)
        }
    }

    @Test
    fun staleChoiceDoesNotRollAndMissStillConsumesTheReaction() {
        val paused = motion.begin(grid, order)
        assertThrows(IllegalArgumentException::class.java) { motion.answer(paused, source, 0, true) }
        assertTrue(thrown.isEmpty())
        faces.add(1)
        val done = motion.answer(paused, source, paused.state.version, true)
        assertTrue(done.completed)
        assertFalse(done.stopped)
        assertEquals(30, done.state.victim.actor.hp.value)
        assertEquals(0, done.state.fighters.getValue(source).resources.getValue(reaction).left)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun spentMovementAndLostReactionAreSeparateAndForcedDistanceIsBounded() {
        val tired = grid.copy(fighters = grid.fighters + (target to grid.victim.tweaked(movementLeft = 0.0)))
        assertThrows(IllegalArgumentException::class.java) { motion.begin(tired, order) }
        val reactionMove = order.copy(travel = Travel.UsingReaction(Feet(5)))
        val paused = motion.begin(tired, reactionMove)
        assertEquals(source, paused.waitingFor)
        val moved = motion.answer(paused, source, paused.state.version, false)
        assertEquals(0.0, moved.state.victim.movementLeft)
        assertEquals(step.to, moved.state.victim.point)
        val invalid = order.copy(travel = Travel.Displacement(Feet(4)))
        assertThrows(IllegalArgumentException::class.java) { motion.begin(grid, invalid) }
        val jump = order.copy(travel = Travel.Teleport, steps = listOf(step.copy(to = Point3(45.0, 0.0, 0.0))))
        assertEquals(45.0, motion.begin(grid, jump).state.victim.point.x)
    }
}
