package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Help supplies the shared AttackRoll Advantage fact to Sneak Attack after the helper moves away. */
internal class CombatAttackHelpSneakTest : CampaignSneakFixture() {
    @Test
    fun helpAloneEnablesSneakAfterTheAllyLeavesAndSurvivesTheDamageDecisionRestart() {
        openParty()
        order("END_TURN")
        reveal("p2")
        order("HELP_ATTACK:resident:opening")
        order("RETREAT:resident:opening")
        npc("DECLINE")
        order("END_TURN")
        npc("END_TURN")
        val turn = reveal("p1")
        assertEquals(listOf(-5, 10), positions(turn)["p2"])
        assertEquals(listOf(mapOf("helper" to "p2", "target" to "resident:opening")), battle(turn)["attackHelp"])
        val hp = npcHp()
        val retry = cmd(CampaignVerb.BATTLE, mapOf("order" to "WEAPON:resident:opening"))
        val pending = attack(listOf(1, 12, 1, 2))
        assertPending(pending)
        assertEquals(listOf(20, 20), sides())
        assertEquals(emptyList<Any>(), battle(pending)["attackHelp"])
        assertEquals(pending, run(retry))
        assertEquals(pending, run())
        saved()
        val damageRetry = cmd(CampaignVerb.BATTLE, mapOf("order" to "SNEAK_ATTACK"))
        val damage = order("SNEAK_ATTACK")
        assertEquals(3, battle(damage)["damage"])
        assertEquals(hp - 3, npcHp())
        assertEquals(listOf(4, 6), sides())
        assertEquals(damage, run(damageRetry))
        assertEquals(damage, run())
        saved()
        assertTrue(faces.isEmpty())
    }
}
