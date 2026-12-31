package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Human grid choices reuse passage costs, occupancy and the ordinary resident reaction. */
internal class PartyGridMovementTest : PartyBattleMovementFixture() {
    @Test
    fun everyFreeNeighborUsesItsExactDirectionAndOneGridCostWithoutDice() {
        val initial = frame(first.hero)
        val start = initial.copy(
            state = initial.state.copy(
                fighters = initial.state.fighters + mapOf(
                    second.hero to initial.state.fighters.getValue(second.hero).relocated(point = Point3(-15.0, 15.0, 0.0)),
                    npc to initial.state.fighters.getValue(npc).relocated(point = Point3(15.0, 15.0, 0.0)),
                ),
            ),
        )
        val expected = mapOf(
            "STEP_N" to Point3(0.0, -5.0, 0.0),
            "STEP_NE" to Point3(5.0, -5.0, 0.0),
            "STEP_E" to Point3(5.0, 0.0, 0.0),
            "STEP_SE" to Point3(5.0, 5.0, 0.0),
            "STEP_S" to Point3(0.0, 5.0, 0.0),
            "STEP_SW" to Point3(-5.0, 5.0, 0.0),
            "STEP_W" to Point3(-5.0, 0.0, 0.0),
            "STEP_NW" to Point3(-5.0, -5.0, 0.0),
        )
        assertEquals(expected.keys, motion.legal(start).filter { it in gridOrderKeys }.toSet())
        expected.forEach { (key, point) ->
            val moved = motion.step(start, BattleOrder.valueOf(key))
            assertEquals(point, moved.state.fighters.getValue(first.hero).point)
            assertEquals(25.0, moved.state.fighters.getValue(first.hero).movementLeft)
            assertEquals(start.state.fighters.getValue(second.hero), moved.state.fighters.getValue(second.hero))
            assertNull(moved.passage)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun occupiedNeighborNpcAndBlockedOrPendingFramesRejectBeforeAnyCostOrRoll() {
        val start = frame(first.hero)
        assertFalse("STEP_E" in motion.legal(start))
        assertFalse("STEP_S" in motion.legal(start))
        assertThrows(IllegalArgumentException::class.java) { motion.step(start, BattleOrder.STEP_E) }
        assertFalse(motion.legal(frame()).any { it in gridOrderKeys })
        assertThrows(IllegalArgumentException::class.java) { motion.step(frame(), BattleOrder.STEP_N) }
        val unit = start.state.fighters.getValue(first.hero)
        val exhausted = start.copy(
            state = start.state.copy(
                fighters =
                start.state.fighters + (first.hero to unit.tweaked(movementLeft = 0.0)),
            ),
        )
        val restrained = start.copy(
            state = start.state.copy(
                fighters =
                start.state.fighters + (first.hero to unit.tweaked(conditions = setOf(Condition.RESTRAINED))),
            ),
        )
        val beams = start.copy(pendingBeams = PendingSpellBeams(first.hero, requireNotNull(CampaignSpell.byOrder("ELDRITCH_BLAST")), 1))
        for (blocked in listOf(exhausted, restrained, beams, start.copy(deathSaveDue = true), start.copy(truce = true))) {
            assertFalse(motion.legal(blocked).any { it in gridOrderKeys })
            assertThrows(IllegalArgumentException::class.java) { motion.step(blocked, BattleOrder.STEP_N) }
        }
        val waiting = motion.step(start, BattleOrder.STEP_W)
        assertTrue(waiting.reacting)
        assertFalse(motion.legal(waiting).any { it in gridOrderKeys })
        assertThrows(IllegalArgumentException::class.java) { motion.step(waiting, BattleOrder.STEP_N) }
        assertEquals(30.0, start.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun frightenedDirectionIsRejectedByTheSharedGridAdmissionBeforePassageStarts() {
        val initial = frame(first.hero)
        val far = initial.state.fighters.getValue(npc).relocated(point = Point3(15.0, 0.0, 0.0))
        val open = initial.state.copy(fighters = initial.state.fighters + (npc to far))
        val fear = engine.apply(open, trigger.copy(source = npc, target = first.hero), Effect.ApplyCondition(Condition.FRIGHTENED))
        val start = initial.copy(state = fear)
        assertFalse("STEP_E" in motion.legal(start))
        assertTrue("STEP_W" in motion.legal(start))
        assertThrows(IllegalArgumentException::class.java) { motion.step(start, BattleOrder.STEP_E) }
        assertEquals(Point3(0.0, 0.0, 0.0), start.state.fighters.getValue(first.hero).point)
        assertEquals(30.0, start.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun leavingReachPausesAtOriginAndConsumesOnlyTheExistingReactionBeforeCrossing() {
        val start = frame(first.hero)
        val waiting = motion.step(start, BattleOrder.STEP_W)
        assertEquals(npc, waiting.next)
        assertEquals(Point3(0.0, 0.0, 0.0), waiting.state.fighters.getValue(first.hero).point)
        assertEquals(30.0, waiting.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
        faces.add(15)
        val moved = motion.answer(waiting, BattleOrder.ACCEPT)
        assertNull(moved.passage)
        assertEquals(Point3(-5.0, 0.0, 0.0), moved.state.fighters.getValue(first.hero).point)
        assertEquals(25.0, moved.state.fighters.getValue(first.hero).movementLeft)
        assertEquals(0, moved.state.fighters.getValue(npc).resources.getValue(reaction).left)
        assertEquals(1, moved.damage)
        assertEquals(listOf(20), thrown)
    }
}
