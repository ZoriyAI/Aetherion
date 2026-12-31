package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleMovementTest : PartyBattleMovementFixture() {

    @Test
    fun firstHeroDeclinesSecondAcceptsAndOnlyThenTheNpcCrossesTheirBoundaries() {
        val start = frame()
        val waiting = motion.move(start, BattleOrder.RETREAT, first.hero)
        assertEquals(first.hero, waiting.next)
        assertEquals(Point3(5.0, 0.0, 0.0), waiting.state.fighters.getValue(npc).point)
        assertEquals(30.0, waiting.state.fighters.getValue(npc).movementLeft)
        assertTrue(thrown.isEmpty())
        val secondWindow = motion.answer(waiting, BattleOrder.DECLINE)
        assertEquals(second.hero, secondWindow.next)
        assertEquals(1, secondWindow.state.fighters.getValue(first.hero).resources.getValue(reaction).left)
        assertTrue(thrown.isEmpty())
        faces.add(15)
        val moved = motion.answer(secondWindow, BattleOrder.ACCEPT)
        assertNull(moved.passage)
        assertEquals(Point3(10.0, 0.0, 0.0), moved.state.fighters.getValue(npc).point)
        assertEquals(25.0, moved.state.fighters.getValue(npc).movementLeft)
        assertEquals(0, moved.state.fighters.getValue(second.hero).resources.getValue(reaction).left)
        assertEquals(listOf(20), thrown)
        assertEquals(npc, moved.order.current)
        assertEquals(true, moved.hit)
        assertEquals(1, moved.damage)
    }

    @Test
    fun movementAndDecliningNeverInventAnyRollAndDisengageSuppressesEveryOpponent() {
        val start = frame()
        val moved = motion.move(start.copy(disengaged = setOf(npc)), BattleOrder.RETREAT, first.hero)
        assertNull(moved.passage)
        assertEquals(25.0, moved.state.fighters.getValue(npc).movementLeft)
        assertEquals(1, moved.state.fighters.getValue(first.hero).resources.getValue(reaction).left)
        assertEquals(1, moved.state.fighters.getValue(second.hero).resources.getValue(reaction).left)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun directSightAndEveryReactorsActualConditionsDetermineItsOwnWindow() {
        for (line in listOf(SightLine(Cover.TOTAL, false), SightLine(Cover.NONE, true))) {
            val initial = frame()
            val start = initial.copy(state = initial.state.copy(lines = mapOf((first.hero to npc) to line)))
            assertEquals(second.hero, motion.move(start, BattleOrder.RETREAT, first.hero).next)
        }
        val initial = frame()
        val blind = initial.state.fighters.getValue(first.hero).tweaked(conditions = setOf(Condition.BLINDED))
        val start = initial.copy(state = initial.state.copy(fighters = initial.state.fighters + (first.hero to blind)))
        assertEquals(second.hero, motion.move(start, BattleOrder.RETREAT, first.hero).next)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun legalKeysNameTargetsAndMovementRemainsPossibleWithEqualXAndOccupiedDirectSquares() {
        val initial = frame(current = first.hero)
        val far = initial.state.fighters.getValue(second.hero).relocated(point = Point3(0.0, 15.0, 0.0))
        val start = initial.copy(state = initial.state.copy(fighters = initial.state.fighters + (second.hero to far)))
        assertTrue("APPROACH:p2" in motion.legal(start))
        assertTrue("RETREAT:resident:opening" in motion.legal(start))
        assertFalse("APPROACH:resident:opening" in motion.legal(start))
        val moved = motion.move(start, BattleOrder.APPROACH, second.hero)
        assertEquals(Point3(0.0, 5.0, 0.0), moved.state.fighters.getValue(first.hero).point)
        assertEquals(25.0, moved.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { motion.move(start, BattleOrder.APPROACH, first.hero) }
    }

    @Test
    fun noLegalMovementWhenProneCostExceedsRemainingMovement() {
        val initial = frame()
        val unit = initial.state.fighters.getValue(npc).tweaked(conditions = setOf(Condition.PRONE), movementLeft = 5.0)
        val start = initial.copy(state = initial.state.copy(fighters = initial.state.fighters + (npc to unit)))
        assertTrue(motion.legal(start).isEmpty())
        assertThrows(IllegalArgumentException::class.java) { motion.move(start, BattleOrder.RETREAT, first.hero) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun geometryRoutesAroundABlockedApproachWithoutEnteringAnotherParticipantsSquare() {
        val origin = Point3(0.0, 0.0, 0.0)
        val target = Point3(10.0, 0.0, 0.0)
        val occupied = setOf(target, Point3(5.0, -5.0, 0.0), Point3(5.0, 0.0, 0.0), Point3(5.0, 5.0, 0.0))
        val next = requireNotNull(PartyBattleMovementGeometry.step(origin, target, occupied, true) { _, _ -> true })
        assertNull(PartyBattleMovementGeometry.step(origin, target, occupied, true) { from, _ -> from == origin })
        assertFalse(next in occupied)
        assertEquals(5.0, maxOf(kotlin.math.abs(next.x), kotlin.math.abs(next.y)))
        assertEquals(next, PartyBattleMovementGeometry.step(origin, target, occupied, true) { _, _ -> true })
    }
}
