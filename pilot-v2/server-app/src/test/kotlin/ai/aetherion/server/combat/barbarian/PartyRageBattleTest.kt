package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyRageBattleTest : CampaignRageFixtureTest() {
    @Test
    fun onlyTheActingBarbarianSpendsAndNextOwnTurnCanExtendAndReplay() {
        val game = rageParty()
        val hero = ActorId("p1")
        val start = beginRageParty(game)
        assertTrue("RAGE" in start.legal)
        assertFalse("EXTEND_RAGE" in start.legal)
        val ally = start.actors.getValue("p2")
        var current = battle.group.act(game, start, "RAGE")
        assertNotNull(current.frame.state.fighters.getValue(hero).rage)
        assertEquals(ally, current.actors.getValue("p2"))
        assertEquals(1, current.actors.getValue("p1").left(Pool.ACTION))
        assertEquals(0, current.actors.getValue("p1").left(Pool.BONUS_ACTION))
        assertEquals(1, current.actors.getValue("p1").left(Pool.RAGE))
        assertTrue(current.journal.decisions.last().rolls.isEmpty())
        current = nextOwnTurn(game, current)
        assertTrue("EXTEND_RAGE" in current.legal)
        val allyAfterTurn = current.actors.getValue("p2")
        current = battle.group.act(game, current, "EXTEND_RAGE")
        assertEquals(1, current.actors.getValue("p1").left(Pool.ACTION))
        assertEquals(0, current.actors.getValue("p1").left(Pool.BONUS_ACTION))
        assertEquals(1, current.actors.getValue("p1").left(Pool.RAGE))
        assertEquals(allyAfterTurn, current.actors.getValue("p2"))
        assertRageReplay(game, current)
        current = nextOwnTurn(game, current)
        assertNotNull(current.frame.state.fighters.getValue(hero).rage)
        current = battle.group.act(game, current, "END_TURN")
        assertNull(current.frame.state.fighters.getValue(hero).rage)
        assertRageReplay(game, current)
    }

    @Test
    fun ordinaryStrengthWeaponAndUnarmedGainTwoAndDexterityDoesNot() {
        for (ability in listOf(null, "STR", "DEX")) {
            val game = rageParty(ability = ability)
            val start = beginRageParty(game)
            val raging = battle.group.act(game, start, "RAGE")
            val key = if (ability == null) "STRIKE:resident:opening" else "WEAPON:resident:opening"
            val rolls = if (ability == null) listOf(15) else listOf(15, 1)
            faces.addAll(rolls)
            val ordinary = battle.group.act(game, start, key)
            faces.addAll(rolls)
            val enhanced = battle.group.act(game, raging, key)
            assertEquals(true, ordinary.frame.hit)
            assertEquals(true, enhanced.frame.hit)
            assertEquals(1, ordinary.frame.damage)
            assertEquals(if (ability == "DEX") 1 else 3, enhanced.frame.damage)
            assertEquals(ordinary.journal.decisions.last().rolls, enhanced.journal.decisions.last().rolls)
            assertEquals(ordinary.actors.getValue("p2"), enhanced.actors.getValue("p2"))
            assertRageReplay(game, enhanced)
        }
    }

    @Test
    fun opportunityAttacksKeepStrengthBonusAndExcludeDexterityWithoutExtraUses() {
        for (ability in listOf(null, "STR", "DEX")) {
            val game = rageParty(ability = ability)
            var current = battle.group.act(game, beginRageParty(game), "RAGE")
            current = battle.group.act(game, current, "END_TURN")
            current = battle.group.act(game, current, "END_TURN")
            current = battle.group.act(game, current, "RETREAT:p1")
            assertTrue(current.reaction)
            assertFalse("RAGE" in current.legal)
            assertFalse("EXTEND_RAGE" in current.legal)
            faces.addAll(if (ability == null) listOf(15) else listOf(15, 1))
            current = battle.group.act(game, current, if (ability == null) "ACCEPT" else "ACCEPT_WEAPON")
            assertEquals(true, current.frame.hit)
            assertEquals(if (ability == "DEX") 1 else 3, current.frame.damage)
            assertEquals(0, current.actors.getValue("p1").left(Pool.REACTION))
            assertEquals(1, current.actors.getValue("p1").left(Pool.RAGE))
            assertRageReplay(game, current)
        }
    }

    @Test
    fun nextTurnMissContinuesRageAndForgedTargetAndOtherClassRejectWithoutDice() {
        val game = rageParty()
        val start = beginRageParty(game)
        for (key in listOf("RAGE:p2", "EXTEND_RAGE", "EXTEND_RAGE:p2")) {
            assertThrows(IllegalArgumentException::class.java) { battle.group.act(game, start, key) }
        }
        var current = battle.group.act(game, start, "RAGE")
        current = nextOwnTurn(game, current)
        faces.add(1)
        current = battle.group.act(game, current, "STRIKE:resident:opening")
        assertEquals(false, current.frame.hit)
        assertEquals(0, current.frame.damage)
        assertEquals(1, current.actors.getValue("p1").left(Pool.BONUS_ACTION))
        assertEquals(listOf(ThrownFace(20, 1)), current.journal.decisions.last().rolls)
        current = nextOwnTurn(game, current)
        assertNotNull(current.frame.state.fighters.getValue(ActorId("p1")).rage)
        assertRageReplay(game, current)
        val fighter = rageParty(basis = ClassBasis.FIGHTER)
        val unavailable = beginRageParty(fighter)
        val before = thrown.toList()
        assertFalse("RAGE" in unavailable.legal)
        assertThrows(IllegalArgumentException::class.java) { battle.group.act(fighter, unavailable, "RAGE") }
        assertEquals(before, thrown)
    }

    private fun nextOwnTurn(game: CampaignSessionV2, current: PartyResult): PartyResult {
        var next = battle.group.act(game, current, "END_TURN")
        repeat(2) {
            assertFalse("RAGE" in next.legal)
            assertFalse("EXTEND_RAGE" in next.legal)
            next = battle.group.act(game, next, "END_TURN")
        }
        assertEquals(ActorId("p1"), next.frame.next)
        return next
    }
}
