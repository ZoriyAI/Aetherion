package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.MeleeOption
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Travel
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageBoundaryTest : CombatFixture() {
    private val motion = PassageEngine(engine)
    private val option = MeleeOption(source, Feet(5), SightLine(Cover.NONE, false), 5, weapon, 3)
    private val step = PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(option))
    private val order = Passage(target, turn, Travel.Walk, listOf(step))
    private val grid = initial(fighter(target).relocated(point = Point3(5.0, 0.0, 0.0))).copy(metric = DistanceMetric.TACTICAL_GRID_5FT)

    @Test
    fun noAlternateAttackMayChangeTheReactorReachOrSightOrBeInventedAtDecisionTime() {
        val otherOptions = listOf(
            option.copy(reactor = target),
            option.copy(reach = Feet(10)),
            option.copy(sight = SightLine(Cover.HALF, false)),
            option.copy(alternative = option),
        )
        otherOptions.forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { option.copy(alternative = invalid) }
        }
        val offer = motion.begin(grid, order)
        assertThrows(IllegalArgumentException::class.java) {
            motion.answer(offer, source, offer.state.version, accept = true, useAlternative = true)
        }
        assertTrue(thrown.isEmpty())
        assertEquals(1, offer.state.fighters.getValue(source).resources.getValue(reaction).left)
    }

    @Test
    fun failedConcentrationKeepsTheStepOpenUntilTheDragonChooses() {
        val stats = requireNotNull(catalog.findRecord(BlueprintId("monster:adult-red-dragon"))?.facts?.monster)
        val dragon = grid.victim.tweaked(creature = CreatureState(stats))
        val state = grid.copy(fighters = grid.fighters + (target to dragon))
            .step(Effect.StartConcentration(SpellId("focus")), self)
        faces.addAll(listOf(18, 3, 2))
        val offer = motion.begin(state, order)
        val hit = motion.answer(offer, source, offer.state.version, true)
        val pending = motion.concentration(hit, target, hit.state.version, 0)
        assertEquals(target, pending.waitingFor)
        assertEquals(0, pending.cursor)
        assertEquals(dragon.point, pending.state.victim.point)
        assertEquals(30.0, pending.state.victim.movementLeft)
        val resolved = motion.resistance(pending, target, pending.state.version, true)
        assertTrue(resolved.completed)
        assertEquals(2, resolved.state.victim.creature!!.resistanceLeft)
        assertEquals(25.0, resolved.state.victim.movementLeft)
        assertEquals(step.to, resolved.state.victim.point)
        assertEquals(0, resolved.state.fighters.getValue(source).resources.getValue(reaction).left)
        assertEquals(listOf(20, 8, 20), thrown)
    }

    @Test
    fun adjacentDiagonalIsStillInReachAndOnlyTheNextStepProvokes() {
        val guard = fighter(source).relocated(point = Point3(0.0, 5.0, 0.0))
        val start = initial(attacker = guard).copy(metric = DistanceMetric.TACTICAL_GRID_5FT)
        val near = step.copy(to = Point3(5.0, 0.0, 0.0))
        val adjacent = motion.begin(start, order.copy(steps = listOf(near)))
        assertTrue(adjacent.completed)
        assertNull(adjacent.waitingFor)
        val offer = motion.begin(start, order.copy(steps = listOf(near, step)))
        assertEquals(1, offer.cursor)
        assertEquals(source, offer.waitingFor)
        assertEquals(near.to, offer.state.victim.point)
        assertEquals(25.0, offer.state.victim.movementLeft)
        val decline = motion.answer(offer, source, offer.state.version, false)
        assertEquals(1, decline.state.fighters.getValue(source).resources.getValue(reaction).left)
        assertTrue(thrown.isEmpty())
        faces.add(1)
        val miss = motion.answer(offer, source, offer.state.version, true)
        assertEquals(0, miss.state.fighters.getValue(source).resources.getValue(reaction).left)
        assertEquals(listOf(20), thrown)
        for (result in listOf(decline, miss)) {
            assertTrue(result.completed)
            assertEquals(30, result.state.victim.actor.hp.value)
            assertEquals(20.0, result.state.victim.movementLeft)
            assertEquals(step.to, result.state.victim.point)
        }
    }
}
