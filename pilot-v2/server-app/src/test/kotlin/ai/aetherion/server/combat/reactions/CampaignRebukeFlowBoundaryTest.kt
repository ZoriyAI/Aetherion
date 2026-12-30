package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowBoundaryTest : CampaignRebukeFlowFixture() {
    @Test
    fun missAndSpentPactSlotNeverCreateAReactionOrConsumeAnUnrequestedRoll() {
        val sheet = warlock()
        val initial = duel(sheet)
        faces.add(1)
        val miss = battle.act(sheet, initial.journal, BattleOrder.STRIKE)
        assertEquals(false, miss.frame.hit)
        assertNull(miss.frame.rebuke)
        assertFalse(miss.reaction)
        assertEquals(miss, replay.resume(sheet, roundTrip(miss.journal, BattleJournal::class.java)))
        val fresh = ActorRuntimeState.fresh(sheet)
        val spent = fresh.copy(slots = fresh.slots.map { it.copy(used = it.maximum) })
        faces.addAll(listOf(1, 20))
        val next = battle.start(sheet, spent, 30)
        faces.add(19)
        val hit = battle.act(sheet, next.journal, BattleOrder.STRIKE)
        assertEquals(true, hit.frame.hit)
        assertNull(hit.frame.rebuke)
        assertFalse(hit.reaction)
        assertEquals(1, hit.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(spent.slots, hit.actor.slots)
        assertEquals(hit, replay.resume(sheet, roundTrip(hit.journal, BattleJournal::class.java)))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun acceptedFirstRebukeResumesSecondNpcOpportunityWithoutGrantingAnotherRebuke() {
        val game = party()
        val initial = beginParty(game, heroFirst = true, multiple = true)
        val crossing = battle.group.act(game, initial, "RETREAT:${firstNpc.raw}")
        faces.add(19)
        val waiting = battle.group.act(game, crossing, "ACCEPT")
        faces.addAll(listOf(20, 1, 1))
        val first = battle.group.act(game, waiting, "HELLISH_REBUKE")
        assertEquals(secondNpc, first.frame.next)
        assertEquals(Point3(0.0, 0.0, 0.0), first.frame.state.fighters.getValue(ActorId("p1")).point)
        assertEquals(30.0, first.actors.getValue("p1").movementLeft)
        assertEquals(first, replay.group.resume(game, roundTrip(first.journal, PartyJournal::class.java)))
        faces.add(19)
        val after = battle.group.act(game, first, "ACCEPT")
        assertNull(after.frame.rebuke)
        assertFalse(after.reaction)
        assertEquals(ActorId("p1"), after.frame.next)
        assertEquals(Point3(-5.0, 0.0, 0.0), after.frame.state.fighters.getValue(ActorId("p1")).point)
        assertEquals(25.0, after.actors.getValue("p1").movementLeft)
        assertEquals(initial.actors.getValue("p1").currentHp - 2, after.actors.getValue("p1").currentHp)
        assertEquals(1, after.actors.getValue("p1").slots.single().used)
        assertEquals(0, after.frame.left(ActorId("p1"), Pool.REACTION))
        assertEquals(0, after.frame.left(firstNpc, Pool.REACTION))
        assertEquals(0, after.frame.left(secondNpc, Pool.REACTION))
        assertEquals(after, replay.group.resume(game, roundTrip(after.journal, PartyJournal::class.java)))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun journalCannotOmitAddRetypeOrAttachRebukeDiceToADeclinedDecision() {
        val sheet = warlock()
        val waiting = struck(sheet)
        faces.addAll(listOf(20, 1, 1))
        val after = battle.act(sheet, waiting.journal, BattleOrder.HELLISH_REBUKE)
        val step = after.journal.decisions.last()
        val prefix = after.journal.decisions.dropLast(1)
        val invalid = listOf(
            step.copy(rolls = step.rolls.dropLast(1)),
            step.copy(rolls = step.rolls + ThrownFace(20, 1)),
            step.copy(rolls = listOf(ThrownFace(10, 10)) + step.rolls.drop(1)),
            step.copy(order = BattleOrder.DECLINE_REBUKE),
        )
        invalid.forEach { decision ->
            assertThrows(IllegalArgumentException::class.java) {
                replay.resume(sheet, after.journal.copy(decisions = prefix + decision))
            }
        }
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertTrue(faces.isEmpty())
    }
}
