package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRageDamageTest : CampaignRageFixtureTest() {
    @Test
    fun physicalStrengthWeaponAndUnarmedGainExactlyTwoWhileDexterityWeaponDoesNot() {
        for (ability in listOf(null, "STR", "DEX")) {
            val sheet = rageSheet(ability = ability)
            val start = beginRageBattle(sheet)
            val raging = battle.act(sheet, start.journal, BattleOrder.RAGE)
            val order = if (ability == null) BattleOrder.STRIKE else BattleOrder.WEAPON
            val dice = if (ability == null) listOf(15) else listOf(15, 1)
            faces.addAll(dice)
            val ordinary = battle.act(sheet, start.journal, order)
            faces.addAll(dice)
            val enhanced = battle.act(sheet, raging.journal, order)
            assertEquals(true, ordinary.view["hit"])
            assertEquals(true, enhanced.view["hit"])
            assertEquals(1, ordinary.view["damage"])
            assertEquals(if (ability == "DEX") 1 else 3, enhanced.view["damage"])
            assertEquals(ordinary.journal.decisions.last().rolls, enhanced.journal.decisions.last().rolls)
            assertEquals(ordinary.resident.hp - if (ability == "DEX") 0 else 2, enhanced.resident.hp)
            assertRageReplay(sheet, enhanced)
        }
    }

    @Test
    fun strengthAndDexterityOpportunityAttacksUseTheSameDamageBoundary() {
        for (ability in listOf(null, "STR", "DEX")) {
            val sheet = rageSheet(ability = ability)
            val start = beginRageBattle(sheet)
            val raging = battle.act(sheet, start.journal, BattleOrder.RAGE)
            val npcTurn = battle.act(sheet, raging.journal, BattleOrder.END_TURN)
            val pending = battle.act(sheet, npcTurn.journal, BattleOrder.RETREAT)
            assertTrue(pending.reaction)
            assertFalse("RAGE" in pending.legal())
            assertFalse("EXTEND_RAGE" in pending.legal())
            faces.addAll(if (ability == null) listOf(15) else listOf(15, 1))
            val order = if (ability == null) BattleOrder.ACCEPT else BattleOrder.ACCEPT_WEAPON
            val struck = battle.act(sheet, pending.journal, order)
            assertEquals(true, struck.view["hit"])
            assertEquals(if (ability == "DEX") 1 else 3, struck.view["damage"])
            assertEquals(0, struck.actor.left(Pool.REACTION))
            assertEquals(1, struck.actor.left(Pool.RAGE))
            assertRageReplay(sheet, struck)
        }
    }
}
