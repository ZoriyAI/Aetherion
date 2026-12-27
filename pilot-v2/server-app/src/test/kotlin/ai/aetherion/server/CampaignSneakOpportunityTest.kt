package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSneakOpportunityTest : CampaignSneakFixture() {
    @Test
    fun rogueCanUseSneakAgainOnTheEnemiesTurnAndTheInterruptedStepWaitsForDamage() {
        openParty()
        assertPending(attack(listOf(12, 1, 1)))
        order("SNEAK_ATTACK")
        assertEquals(2, npcHp())
        enemyTurn()
        val before = positions(run())
        npc("RETREAT:p1")
        val offered = reveal("p1")
        assertEquals(true, battle(offered)["reaction"])
        assertEquals("p1", battle(offered)["acting"])
        assertEquals(before, positions(offered))
        faces.addAll(listOf(12, 1, 1))
        val pending = send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true))
        assertPending(pending, opportunity = true)
        assertEquals(before, positions(pending))
        assertEquals(2, npcHp())
        assertEquals(listOf(1, 1), faces.toList())
        assertEquals(pending, run())
        val result = order("SNEAK_ATTACK")
        assertEquals(2, battle(result)["damage"])
        assertEquals(0, npcHp())
        assertEquals(before, positions(result))
        assertFalse(battle(result).containsKey("sneak"))
        assertTrue(faces.isEmpty())
        assertEquals(result, run())
    }

    @Test
    fun skippingOpportunitySneakResumesMovementWithoutRollingExtraD6() {
        openParty()
        assertPending(attack(listOf(12, 1)))
        order("SKIP_SNEAK")
        enemyTurn()
        npc("RETREAT:p1")
        val offered = reveal("p1")
        val before = positions(offered)
        faces.addAll(listOf(12, 1))
        val pending = send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true))
        assertPending(pending, opportunity = true)
        assertEquals(before, positions(pending))
        assertEquals(pending, run())
        val curtain = order("SKIP_SNEAK")
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertEquals(2, npcHp())
        assertEquals(listOf(4), sides())
        val otherReaction = reveal("p2")
        assertEquals(true, battle(otherReaction)["reaction"])
        assertFalse(battle(otherReaction).containsKey("sneak"))
        assertEquals(before, positions(otherReaction))
        val result = send(CampaignVerb.REACT, mapOf("accept" to false))
        val enemy = positions(result).getValue("resident:opening")
        assertEquals(listOf((before.getValue("resident:opening")[0] as Int) + 5, 0), enemy)
        assertTrue(faces.isEmpty())
        assertEquals(result, run())
    }
}
