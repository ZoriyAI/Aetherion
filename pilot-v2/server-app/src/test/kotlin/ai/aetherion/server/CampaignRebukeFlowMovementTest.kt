package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowMovementTest : CampaignRebukeFlowFixture() {
    @Test
    fun npcOpportunityDamageSuspendsDuelMovementBeforeRebukeAndSuccessHalvesOddDamage() {
        val sheet = warlock()
        val initial = duel(sheet, heroFirst = true)
        val crossing = battle.act(sheet, initial.journal, BattleOrder.RETREAT)
        assertEquals(npc, crossing.frame.next)
        faces.add(19)
        val waiting = battle.act(sheet, crossing.journal, BattleOrder.ACCEPT)
        assertOffer(waiting.frame, npc)
        assertEquals(initial.frame.order, waiting.frame.order)
        assertEquals(Point3(0.0, 0.0, 0.0), waiting.frame.state.fighters.getValue(sheet.hero).point)
        assertEquals(30.0, waiting.frame.state.fighters.getValue(sheet.hero).movementLeft)
        assertNotNull(waiting.frame.passage)
        assertEquals(waiting, replay.resume(sheet, roundTrip(waiting.journal, BattleJournal::class.java)))
        faces.addAll(listOf(20, 1, 2))
        val after = battle.act(sheet, waiting.journal, BattleOrder.HELLISH_REBUKE)
        assertEquals(RebukeResult(npc, 13, true, false, 1), after.frame.rebukeResult)
        assertEquals(
            mapOf("target" to "npc", "dc" to 13, "success" to true, "automaticFailure" to false, "damage" to 1),
            after.view["rebukeResult"],
        )
        assertEquals(Point3(-5.0, 0.0, 0.0), after.frame.state.fighters.getValue(sheet.hero).point)
        assertEquals(25.0, after.frame.state.fighters.getValue(sheet.hero).movementLeft)
        assertEquals(initial.frame.order, after.frame.order)
        assertEquals(sheet.hero, after.frame.next)
        assertEquals(1, after.actor.slots.single().used)
        assertEquals(0, after.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(1, after.frame.left(sheet.hero, Pool.ACTION))
        assertEquals(1, after.frame.left(sheet.hero, Pool.BONUS_ACTION))
        assertEquals(0, after.frame.left(npc, Pool.REACTION))
        assertNull(after.frame.passage)
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20, 20, 10, 10), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun decliningRebukeFinishesTheSuspendedDuelStepWithoutSpendingOrRepeatingTheOpportunityAttack() {
        val sheet = warlock()
        val initial = duel(sheet, heroFirst = true)
        val crossing = battle.act(sheet, initial.journal, BattleOrder.RETREAT)
        faces.add(19)
        val waiting = battle.act(sheet, crossing.journal, BattleOrder.ACCEPT)
        val after = battle.act(sheet, waiting.journal, BattleOrder.DECLINE_REBUKE)
        assertEquals(waiting.actor.currentHp, after.actor.currentHp)
        assertEquals(Point3(-5.0, 0.0, 0.0), after.frame.state.fighters.getValue(sheet.hero).point)
        assertEquals(25.0, after.frame.state.fighters.getValue(sheet.hero).movementLeft)
        assertEquals(0, after.actor.slots.single().used)
        assertEquals(1, after.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(1, after.frame.left(sheet.hero, Pool.ACTION))
        assertNull(after.frame.passage)
        assertNull(after.frame.rebukeResult)
        assertTrue(after.journal.decisions.last().rolls.isEmpty())
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20), thrown)
    }
}
