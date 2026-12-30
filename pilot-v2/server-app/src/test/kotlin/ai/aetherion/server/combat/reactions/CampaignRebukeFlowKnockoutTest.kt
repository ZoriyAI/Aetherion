package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowKnockoutTest : CampaignRebukeFlowFixture() {
    @Test
    fun duelDamageThatKnocksTheCasterOutCannotOfferOrSpendThePreparedReaction() {
        val sheet = warlock()
        val hurt = ActorRuntimeState.fresh(sheet).copy(currentHp = 1)
        faces.addAll(listOf(1, 20))
        val initial = battle.start(sheet, hurt, 30)
        faces.add(19)
        val after = battle.act(sheet, initial.journal, BattleOrder.STRIKE)
        assertEquals(0, after.actor.currentHp)
        assertTrue(Condition.UNCONSCIOUS in after.actor.conditions)
        assertTrue(after.actor.unconsciousFromHp)
        assertFalse(after.actor.death.dead)
        assertNull(after.frame.rebuke)
        assertNull(after.frame.rebukeResult)
        assertFalse(after.reaction)
        assertEquals(0, after.actor.slots.single().used)
        assertEquals(1, after.frame.left(sheet.hero, Pool.REACTION))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, after.journal, BattleOrder.HELLISH_REBUKE) }
        assertEquals(after, replay.resume(sheet, roundTrip(after.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun partyDamageThatKnocksTheCasterOutKeepsHisAllyAndBothSpellResourcesUnchanged() {
        val fresh = party()
        val game = fresh.copy(actors = fresh.actors + ("p1" to fresh.actors.getValue("p1").copy(currentHp = 1)))
        val initial = beginParty(game)
        faces.add(19)
        val after = battle.group.act(game, initial, "STRIKE:p1")
        val fallen = after.actors.getValue("p1")
        assertEquals(0, fallen.currentHp)
        assertTrue(Condition.UNCONSCIOUS in fallen.conditions)
        assertTrue(fallen.unconsciousFromHp)
        assertFalse(fallen.death.dead)
        assertNull(after.frame.rebuke)
        assertNull(after.frame.rebukeResult)
        assertFalse(after.reaction)
        assertEquals(initial.actors.getValue("p2"), after.actors.getValue("p2"))
        assertEquals(0, fallen.slots.single().used)
        assertEquals(1, after.frame.left(ActorId("p1"), Pool.REACTION))
        assertThrows(IllegalArgumentException::class.java) { battle.group.act(game, after, "HELLISH_REBUKE") }
        assertEquals(after, replay.group.resume(game, roundTrip(after.journal, PartyJournal::class.java)))
        assertEquals(listOf(20, 20, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }
}
