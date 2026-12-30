package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRageBattleTest : CampaignRageFixtureTest() {
    @Test
    fun rageSpendsOnlyBonusAndOneUseWithoutRollingAndRestoresFromJournal() {
        val sheet = rageSheet()
        val initial = ActorRuntimeState.fresh(sheet).copy(concentration = "spell:bless")
        assertNull(initial.resources.singleOrNull { it.pool == Pool.RAGE })
        val start = beginRageBattle(sheet, initial)
        assertTrue("RAGE" in start.legal())
        assertFalse("EXTEND_RAGE" in start.legal())
        val before = thrown.toList()
        val raging = battle.act(sheet, start.journal, BattleOrder.RAGE)
        assertNotNull(raging.frame.state.fighters.getValue(sheet.hero).rage)
        assertEquals(1, raging.actor.left(Pool.ACTION))
        assertEquals(0, raging.actor.left(Pool.BONUS_ACTION))
        assertEquals(1, raging.actor.left(Pool.REACTION))
        assertEquals(1, raging.actor.left(Pool.RAGE))
        assertNull(raging.actor.concentration)
        assertFalse("RAGE" in raging.legal())
        assertFalse("EXTEND_RAGE" in raging.legal())
        assertTrue(raging.journal.decisions.single().rolls.isEmpty())
        assertEquals(before, thrown)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, raging.journal, BattleOrder.RAGE) }
        assertRageReplay(sheet, raging)
        assertEquals(before, thrown)
    }

    @Test
    fun nextOwnTurnCanExtendForBonusOnlyThenInactivityEndsRageWithoutRestoringUses() {
        val sheet = rageSheet()
        var current = battle.act(sheet, beginRageBattle(sheet).journal, BattleOrder.RAGE)
        current = nextOwnTurn(sheet, current)
        assertNotNull(current.frame.state.fighters.getValue(sheet.hero).rage)
        assertTrue("EXTEND_RAGE" in current.legal())
        assertFalse("RAGE" in current.legal())
        current = battle.act(sheet, current.journal, BattleOrder.DISENGAGE)
        current = battle.act(sheet, current.journal, BattleOrder.EXTEND_RAGE)
        assertEquals(0, current.actor.left(Pool.ACTION))
        assertEquals(0, current.actor.left(Pool.BONUS_ACTION))
        assertEquals(1, current.actor.left(Pool.RAGE))
        assertTrue(current.journal.decisions.last().rolls.isEmpty())
        assertRageReplay(sheet, current)
        current = nextOwnTurn(sheet, current)
        assertNotNull(current.frame.state.fighters.getValue(sheet.hero).rage)
        current = battle.act(sheet, current.journal, BattleOrder.END_TURN)
        assertNull(current.frame.state.fighters.getValue(sheet.hero).rage)
        assertEquals(1, current.actor.left(Pool.RAGE))
        assertRageReplay(sheet, current)
    }

    @Test
    fun aMissOnTheNextOwnTurnContinuesRageWithoutDamageOrSpendingBonus() {
        val sheet = rageSheet()
        var current = battle.act(sheet, beginRageBattle(sheet).journal, BattleOrder.RAGE)
        current = nextOwnTurn(sheet, current)
        faces.add(1)
        current = battle.act(sheet, current.journal, BattleOrder.STRIKE)
        assertEquals(false, current.view["hit"])
        assertEquals(0, current.view["damage"])
        assertEquals(1, current.actor.left(Pool.BONUS_ACTION))
        assertEquals(listOf(ThrownFace(20, 1)), current.journal.decisions.last().rolls)
        current = nextOwnTurn(sheet, current)
        assertNotNull(current.frame.state.fighters.getValue(sheet.hero).rage)
        assertRageReplay(sheet, current)
    }

    @Test
    fun heavyArmorAndAnotherClassRejectRageAndInactiveExtensionBeforeDiceOrResourceSpend() {
        for (sheet in listOf(rageSheet(armor = HeroArmor.RING_MAIL), rageSheet(basis = ClassBasis.FIGHTER))) {
            val start = beginRageBattle(sheet)
            assertFalse("RAGE" in start.legal())
            assertFalse("EXTEND_RAGE" in start.legal())
            val before = thrown.toList()
            for (order in listOf(BattleOrder.RAGE, BattleOrder.EXTEND_RAGE)) {
                assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, start.journal, order) }
            }
            assertEquals(before, thrown)
            assertNull(start.actor.resources.singleOrNull { it.pool == Pool.RAGE })
            assertRageReplay(sheet, start)
        }
    }

    private fun nextOwnTurn(sheet: CharacterSheet, current: BattleOutcome): BattleOutcome {
        val npc = battle.act(sheet, current.journal, BattleOrder.END_TURN)
        assertFalse("RAGE" in npc.legal())
        assertFalse("EXTEND_RAGE" in npc.legal())
        return battle.act(sheet, npc.journal, BattleOrder.END_TURN)
    }
}
