package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowPartyTest : CampaignRebukeFlowFixture() {
    @Test
    fun partyNpcHitOffersOnlyTheInjuredHeroAndAcceptanceReplaysExactTargetAndPayment() {
        val game = party()
        val initial = beginParty(game)
        faces.add(19)
        val waiting = battle.group.act(game, initial, "STRIKE:p1")
        assertOffer(waiting.frame, firstNpc)
        assertEquals(firstNpc, waiting.frame.order.current)
        assertEquals(setOf("HELLISH_REBUKE", "DECLINE_REBUKE"), waiting.legal.toSet())
        assertTrue(waiting.reaction)
        assertEquals(mapOf("attacker" to firstNpc.raw, "damage" to 1, "dc" to 13), waiting.view(game)["rebuke"])
        assertEquals(waiting, replay.group.resume(game, roundTrip(waiting.journal, PartyJournal::class.java)))
        assertThrows(IllegalArgumentException::class.java) { battle.group.act(game, waiting, "ACCEPT") }
        assertThrows(IllegalArgumentException::class.java) { battle.group.act(game, waiting, "HELLISH_REBUKE:${secondNpc.raw}") }
        faces.addAll(listOf(20, 2, 3))
        val after = battle.group.act(game, waiting, "HELLISH_REBUKE")
        assertEquals(RebukeResult(firstNpc, 13, true, false, 2), after.frame.rebukeResult)
        assertEquals(waiting.frame.order, after.frame.order)
        assertEquals(waiting.actors.getValue("p2"), after.actors.getValue("p2"))
        assertEquals(1, after.actors.getValue("p1").slots.single().used)
        assertEquals(0, after.frame.left(ActorId("p1"), Pool.REACTION))
        assertEquals(1, after.frame.left(ActorId("p1"), Pool.ACTION))
        assertEquals(0, after.frame.left(firstNpc, Pool.ACTION))
        assertEquals("p1", after.journal.decisions.last().owner)
        assertEquals(listOf(ThrownFace(20, 20), ThrownFace(10, 2), ThrownFace(10, 3)), after.journal.decisions.last().rolls)
        assertEquals(after, replay.group.resume(game, roundTrip(after.journal, PartyJournal::class.java)))
        assertEquals(listOf(20, 20, 20, 20, 20, 10, 10), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun unpreparedPartyWarlockDoesNotGainAnOfferAndHisAlliesDamageCannotTriggerHisSpell() {
        val legacy = party(selected = false)
        val initial = beginParty(legacy)
        faces.add(19)
        val hit = battle.group.act(legacy, initial, "STRIKE:p1")
        assertNull(hit.frame.rebuke)
        assertFalse(hit.reaction)
        assertEquals(hit, replay.group.resume(legacy, roundTrip(hit.journal, PartyJournal::class.java)))
        val prepared = party()
        val another = beginParty(prepared)
        faces.add(19)
        val ally = battle.group.act(prepared, another, "STRIKE:p2")
        assertNull(ally.frame.rebuke)
        assertFalse(ally.reaction)
        assertEquals(0, ally.actors.getValue("p1").slots.single().used)
        assertEquals(1, ally.frame.left(ActorId("p1"), Pool.REACTION))
        assertEquals(ally, replay.group.resume(prepared, roundTrip(ally.journal, PartyJournal::class.java)))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun decliningFirstRebukeKeepsSecondNpcOpportunityQueuedBeforeTheSameMovementStep() {
        val game = party()
        val initial = beginParty(game, heroFirst = true, multiple = true)
        val crossing = battle.group.act(game, initial, "RETREAT:${firstNpc.raw}")
        assertEquals(firstNpc, crossing.frame.next)
        faces.add(19)
        val first = battle.group.act(game, crossing, "ACCEPT")
        assertOffer(first.frame, firstNpc)
        assertNotNull(first.frame.passage)
        assertEquals(Point3(0.0, 0.0, 0.0), first.frame.state.fighters.getValue(ActorId("p1")).point)
        val next = battle.group.act(game, first, "DECLINE_REBUKE")
        assertEquals(secondNpc, next.frame.next)
        assertEquals(Point3(0.0, 0.0, 0.0), next.frame.state.fighters.getValue(ActorId("p1")).point)
        assertEquals(30.0, next.actors.getValue("p1").movementLeft)
        assertEquals(next, replay.group.resume(game, roundTrip(next.journal, PartyJournal::class.java)))
        faces.add(19)
        val second = battle.group.act(game, next, "ACCEPT")
        assertOffer(second.frame, secondNpc)
        assertEquals(initial.actors.getValue("p1").currentHp - 2, second.actors.getValue("p1").currentHp)
        faces.addAll(listOf(20, 1, 1))
        val after = battle.group.act(game, second, "HELLISH_REBUKE")
        assertEquals(RebukeResult(secondNpc, 13, true, false, 1), after.frame.rebukeResult)
        assertEquals(Point3(-5.0, 0.0, 0.0), after.frame.state.fighters.getValue(ActorId("p1")).point)
        assertEquals(25.0, after.actors.getValue("p1").movementLeft)
        assertEquals(1, after.actors.getValue("p1").slots.single().used)
        assertEquals(1, after.frame.left(ActorId("p1"), Pool.ACTION))
        assertNull(after.frame.passage)
        assertEquals(after, replay.group.resume(game, roundTrip(after.journal, PartyJournal::class.java)))
        assertTrue(faces.isEmpty())
    }
}
