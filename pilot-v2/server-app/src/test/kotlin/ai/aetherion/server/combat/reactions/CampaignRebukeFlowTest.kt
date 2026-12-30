package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowTest : CampaignRebukeFlowFixture() {
    @Test
    fun npcDamageOffersOnlyExplicitRebukeAndAcceptancePaysOnceWithExactJournalReplay() {
        val sheet = warlock()
        val waiting = struck(sheet)
        assertOffer(waiting.frame, npc)
        assertTrue(waiting.reaction)
        assertEquals(setOf("HELLISH_REBUKE", "DECLINE_REBUKE"), (waiting.view["legal"] as List<*>).toSet())
        assertEquals(mapOf("attacker" to "npc", "damage" to 1, "dc" to 13), waiting.view["rebuke"])
        assertEquals(waiting, replay.resume(sheet, roundTrip(waiting.journal, BattleJournal::class.java)))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, waiting.journal, BattleOrder.ACCEPT) }
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, waiting.journal, BattleOrder.END_TURN) }
        faces.addAll(listOf(1, 9, 6))
        val after = battle.act(sheet, waiting.journal, BattleOrder.HELLISH_REBUKE)
        assertEquals(RebukeResult(npc, 13, false, false, 15), after.frame.rebukeResult)
        assertEquals(waiting.frame.order, after.frame.order)
        assertEquals(waiting.actor.currentHp, after.actor.currentHp)
        assertEquals(1, after.actor.slots.single().used)
        assertEquals(0, after.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(1, after.frame.left(sheet.hero, Pool.ACTION))
        assertEquals(1, after.frame.left(sheet.hero, Pool.BONUS_ACTION))
        assertEquals(0, after.frame.left(npc, Pool.ACTION))
        assertNull(after.frame.rebuke)
        assertNull(after.frame.hit)
        assertFalse(after.reaction)
        assertEquals(listOf(ThrownFace(20, 1), ThrownFace(10, 9), ThrownFace(10, 6)), after.journal.decisions.last().rolls)
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20, 20, 10, 10), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun declineKeepsBothResourcesAndNpcTurnWithoutAnotherRollOrAnotherAction() {
        val sheet = warlock()
        val waiting = struck(sheet)
        val after = battle.act(sheet, waiting.journal, BattleOrder.DECLINE_REBUKE)
        assertEquals(waiting.frame.state, after.frame.state)
        assertEquals(waiting.frame.order, after.frame.order)
        assertEquals(waiting.actor, after.actor)
        assertEquals(npc, after.frame.next)
        assertNull(after.frame.rebuke)
        assertNull(after.frame.rebukeResult)
        assertFalse(after.reaction)
        assertFalse("STRIKE" in (after.view["legal"] as List<*>))
        assertTrue(after.journal.decisions.last().rolls.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, after.journal, BattleOrder.HELLISH_REBUKE) }
        val heroTurn = battle.act(sheet, after.journal, BattleOrder.END_TURN)
        assertEquals(sheet.hero, heroTurn.frame.next)
        assertEquals(1, heroTurn.frame.left(sheet.hero, Pool.ACTION))
        assertEquals(heroTurn, replay.resume(sheet, roundTrip(heroTurn.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20), thrown)
    }

    @Test
    fun legacyWarlockWithoutPreparedSpellReplaysItsHitWithoutGainingAnInterruption() {
        val sheet = warlock(selected = false)
        assertTrue(sheet.spells.isEmpty())
        val after = struck(sheet)
        assertNull(after.frame.rebuke)
        assertNull(after.frame.rebukeResult)
        assertFalse(after.reaction)
        assertFalse(after.view.containsKey("rebuke"))
        assertFalse("HELLISH_REBUKE" in (after.view["legal"] as List<*>))
        assertEquals(npc, after.frame.next)
        assertEquals(0, after.actor.slots.single().used)
        assertEquals(1, after.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }
}
