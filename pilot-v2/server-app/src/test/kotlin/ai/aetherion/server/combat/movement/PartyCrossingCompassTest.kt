package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exhaust every compass pair without depending on the ordering of projected route choices. */
internal class PartyCrossingCompassTest : PartyBattleMovementFixture() {
    private val directions = linkedMapOf(
        "N" to (0.0 to -5.0),
        "NE" to (5.0 to -5.0),
        "E" to (5.0 to 0.0),
        "SE" to (5.0 to 5.0),
        "S" to (0.0 to 5.0),
        "SW" to (-5.0 to 5.0),
        "W" to (-5.0 to 0.0),
        "NW" to (-5.0 to -5.0),
    )

    @Test
    fun everyCompassPairCrossesItsAdjacentAllyAndRejectsAReturnToOrigin() {
        for ((entry, delta) in directions) {
            val via = Point3(delta.first, delta.second, 0.0)
            val initial = frame(first.hero)
            val start = initial.copy(
                state = initial.state.copy(
                    fighters = initial.state.fighters + mapOf(
                        second.hero to initial.state.fighters.getValue(second.hero).relocated(point = via),
                        npc to initial.state.fighters.getValue(npc).relocated(point = Point3(50.0, 50.0, 0.0)),
                    ),
                ),
            )
            checkExits(start, entry, via)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun firstLegReactionKeepsTheOriginAndEntireBudgetUntilTheResidentDeclines() {
        val initial = frame(first.hero)
        val start = initial.copy(
            state = initial.state.copy(
                fighters = initial.state.fighters + (
                    second.hero to initial.state.fighters.getValue(second.hero).relocated(point = Point3(-5.0, 0.0, 0.0))
                    ),
            ),
        )
        val waiting = motion.executeMove(start, "CROSS_W_W")
        assertEquals(npc, waiting.next)
        assertEquals(zero, waiting.state.fighters.getValue(first.hero).point)
        assertEquals(30.0, waiting.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
        val moved = motion.answer(waiting, BattleOrder.DECLINE)
        assertEquals(Point3(-10.0, 0.0, 0.0), moved.state.fighters.getValue(first.hero).point)
        assertEquals(20.0, moved.state.fighters.getValue(first.hero).movementLeft)
        assertNull(moved.passage)
        assertTrue(thrown.isEmpty())
    }

    /** The origin is the only occupied endpoint in this isolated all-directions fixture. */
    private fun checkExits(start: CampaignBattleFrame, entry: String, via: Point3) {
        for ((exit, delta) in directions) {
            val key = "CROSS_${entry}_$exit"
            val destination = Point3(via.x + delta.first, via.y + delta.second, 0.0)
            checkRoute(start, key, destination)
        }
    }

    /** Compare actual passage execution with the selected geometric endpoint and exact two-step cost. */
    private fun checkRoute(start: CampaignBattleFrame, key: String, destination: Point3) {
        if (destination == zero) {
            assertFalse(key in motion.legal(start), key)
            assertThrows(IllegalArgumentException::class.java) { motion.executeMove(start, key) }
            return
        }
        assertTrue(key in motion.legal(start), key)
        val moved = motion.executeMove(start, key)
        assertEquals(destination, moved.state.fighters.getValue(first.hero).point, key)
        assertEquals(20.0, moved.state.fighters.getValue(first.hero).movementLeft, key)
        assertEquals(start.state.fighters.getValue(second.hero), moved.state.fighters.getValue(second.hero))
        assertNull(moved.passage)
    }
}
