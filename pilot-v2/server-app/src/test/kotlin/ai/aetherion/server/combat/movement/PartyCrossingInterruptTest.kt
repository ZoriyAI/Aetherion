package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The preview and the actual queue must follow leg order even when initiative orders the foes differently. */
internal class PartyCrossingInterruptTest : PartyBattleMovementFixture() {
    @Test
    fun eachLegOffersItsOwnReactionInTravelOrder() {
        val rear = ActorId("resident:rear")
        val initial = frame(first.hero)
        val enemy = fighter(rear).relocated(point = Point3(-5.0, -5.0, 0.0))
        val start = initial.copy(
            order = TurnOrder(initial.order.entries + InitiativeRoll(rear, 9, 9), 0),
            state = initial.state.copy(fighters = initial.state.fighters + (rear to enemy)),
        )
        val key = "CROSS_S_S"
        val preview = start.crossings(sheets.keys).getValue(key).preview(start, motion.options(start), key)
        assertEquals(listOf(rear.raw, npc.raw), preview["reactors"])
        val entry = motion.executeMove(start, key)
        assertEquals(rear, entry.next)
        assertEquals(30.0, entry.state.fighters.getValue(first.hero).movementLeft)
        val exit = motion.answer(entry, BattleOrder.DECLINE)
        assertEquals(npc, exit.next)
        assertEquals(25.0, exit.state.fighters.getValue(first.hero).movementLeft)
        val result = motion.answer(exit, BattleOrder.DECLINE)
        assertEquals(20.0, result.state.fighters.getValue(first.hero).movementLeft)
        assertNull(result.passage)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun fallingUnconsciousOnExitStopsInTheAllySquareWithoutBuyingTheLastStep() {
        val initial = frame(first.hero)
        val fighters = initial.state.fighters + (first.hero to fighter(first.hero, hp = 1))
        val start = initial.copy(state = initial.state.copy(fighters = fighters))
        val pending = motion.executeMove(start, "CROSS_S_S")
        faces.add(15)
        val result = motion.answer(pending, BattleOrder.ACCEPT)
        val unit = result.state.fighters.getValue(first.hero)
        assertEquals(0, unit.actor.hp.value)
        assertTrue(Condition.PRONE in unit.conditions)
        assertEquals(fighters.getValue(second.hero).point, unit.point)
        assertEquals(25.0, unit.movementLeft)
        assertFalse(result.reacting)
        assertNull(result.passage)
        assertTrue(motion.legal(result).isEmpty())
    }
}
