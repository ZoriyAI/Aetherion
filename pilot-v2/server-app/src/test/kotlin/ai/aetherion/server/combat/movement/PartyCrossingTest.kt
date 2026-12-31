package ai.aetherion.server

import ai.aetherion.domain.ActorId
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

/** Crossing is a bounded two-step passage through one ally, with admission before any payment. */
internal class PartyCrossingTest : PartyBattleMovementFixture() {
    @Test
    fun nonAlliedMissingAndOccupiedCellsAndForgedKeysRejectWithoutMutation() {
        val start = frame(first.hero)
        for (key in listOf("CROSS_E_E", "CROSS_N_N", "CROSS_S_N", "CROSS_S_NE", "CROSS_S_E:p2", "CROSS_UP_E", "CROSS_S")) {
            rejected(start, key)
        }
        rejected(positioned(second.hero to Point3(0.0, 10.0, 0.0)), "CROSS_S_S")
        rejected(positioned(second.hero to Point3(0.0, 5.0, 5.0)), "CROSS_S_S")
        val enemy = frame(npc)
        assertFalse(motion.legal(enemy).any { it.startsWith("CROSS_") })
        assertThrows(IllegalArgumentException::class.java) { motion.executeMove(enemy, "CROSS_W_S") }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun bothStepsMustBeAffordableAndCrawlingPaysEachLegWithoutStanding() {
        val initial = positioned(npc to Point3(50.0, 50.0, 0.0))
        val actor = initial.state.fighters.getValue(first.hero)
        fun budget(left: Double, prone: Boolean = false) = initial.copy(
            state = initial.state.copy(
                fighters = initial.state.fighters + (
                    first.hero to actor.tweaked(
                        movementLeft = left,
                        conditions = if (prone) setOf(Condition.PRONE) else emptySet(),
                    )
                    ),
            ),
        )
        rejected(budget(5.0), "CROSS_S_S")
        rejected(budget(15.0, prone = true), "CROSS_S_S")
        for (prone in listOf(false, true)) {
            val moved = motion.executeMove(budget(if (prone) 20.0 else 10.0, prone), "CROSS_S_S")
            val after = moved.state.fighters.getValue(first.hero)
            assertEquals(Point3(0.0, 10.0, 0.0), after.point)
            assertEquals(0.0, after.movementLeft)
            assertEquals(prone, Condition.PRONE in after.conditions)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun fearIsCheckedAtEachLegAndPendingChoicesCannotStartAnotherCrossing() {
        val initial = positioned(npc to Point3(15.0, 0.0, 0.0))
        val state = engine.apply(
            initial.state,
            trigger.copy(source = npc, target = first.hero),
            Effect.ApplyCondition(Condition.FRIGHTENED),
        )
        val afraid = initial.copy(state = state)
        rejected(afraid, "CROSS_S_E")
        assertTrue("CROSS_S_W" in motion.legal(afraid))
        val eastAlly = afraid.copy(
            state = afraid.state.copy(
                fighters =
                afraid.state.fighters +
                    (second.hero to afraid.state.fighters.getValue(second.hero).relocated(point = Point3(5.0, 0.0, 0.0))),
            ),
        )
        rejected(eastAlly, "CROSS_E_S")
        for (blocked in listOf(initial.copy(deathSaveDue = true), initial.copy(truce = true))) {
            rejected(blocked, "CROSS_S_S")
        }
        val waiting = motion.executeMove(frame(first.hero), "CROSS_S_S")
        assertTrue(waiting.reacting)
        rejected(waiting, "CROSS_S_S")
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun secondLegReactionPausesAfterOnlyTheFirstPaymentThenDeclinesOrAcceptsOnce() {
        val start = frame(first.hero)
        val waiting = motion.executeMove(start, "CROSS_S_S")
        assertEquals(npc, waiting.next)
        assertEquals(Point3(0.0, 5.0, 0.0), waiting.state.fighters.getValue(first.hero).point)
        assertEquals(25.0, waiting.state.fighters.getValue(first.hero).movementLeft)
        assertTrue(thrown.isEmpty())
        val declined = motion.answer(waiting, BattleOrder.DECLINE)
        assertEquals(Point3(0.0, 10.0, 0.0), declined.state.fighters.getValue(first.hero).point)
        assertEquals(20.0, declined.state.fighters.getValue(first.hero).movementLeft)
        assertEquals(1, declined.state.fighters.getValue(npc).resources.getValue(reaction).left)
        assertNull(declined.passage)
        assertTrue(thrown.isEmpty())
        faces.add(15)
        val accepted = motion.answer(waiting, BattleOrder.ACCEPT)
        assertEquals(Point3(0.0, 10.0, 0.0), accepted.state.fighters.getValue(first.hero).point)
        assertEquals(20.0, accepted.state.fighters.getValue(first.hero).movementLeft)
        assertEquals(0, accepted.state.fighters.getValue(npc).resources.getValue(reaction).left)
        assertEquals(1, accepted.damage)
        assertEquals(listOf(20), thrown)
        assertNull(accepted.passage)
    }

    /** Keep fixture identities and initiative while varying only authoritative spatial facts. */
    private fun positioned(vararg positions: Pair<ActorId, Point3>): CampaignBattleFrame {
        val start = frame(first.hero)
        return start.copy(
            state = start.state.copy(
                fighters = start.state.fighters + positions.associate { (id, point) ->
                    id to start.state.fighters.getValue(id).relocated(point = point)
                },
            ),
        )
    }

    /** Invalid keys are denied before touching the immutable frame or asking the dice port. */
    private fun rejected(start: CampaignBattleFrame, key: String) {
        val rolls = thrown.toList()
        assertFalse(key in motion.legal(start), key)
        assertThrows(IllegalArgumentException::class.java) { motion.executeMove(start, key) }
        assertEquals(rolls, thrown)
    }
}
