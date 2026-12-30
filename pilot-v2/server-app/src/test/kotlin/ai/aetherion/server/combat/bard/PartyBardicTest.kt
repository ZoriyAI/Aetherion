package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBardicTest : CampaignPartyFixture() {
    private fun startBattle() {
        assemble(cast = true)
        invite()
        reveal("p2")
        faces.addAll(listOf(20, 10, 5))
        join()
        reveal("p1")
    }

    private fun order(key: String) = send(CampaignVerb.BATTLE, mapOf("order" to key))

    private fun rejectUnconfirmedGrant() {
        val prior = saved()
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to false))
        }
        assertEquals(prior, saved())
    }

    @Test
    fun grantSpendsBonusAndUseAfterFailedAttackReplaysWithoutAnotherRoll() {
        startBattle()
        assertTrue(run().containsKey("canBardicTargets"))
        rejectUnconfirmedGrant()
        val grant = cmd(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        val granted = run(grant)
        revision++
        assertEquals(granted, run(grant))
        val bard = saved().actors.getValue("p1")
        assertEquals(2, bard.resources.single { it.pool == Pool.BARDIC_INSPIRATION }.left)
        assertEquals(0, bard.resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertEquals(1, bard.resources.single { it.pool == Pool.REACTION }.left)
        assertFalse(granted.containsKey("canBardicTargets"))
        order("END_TURN")
        val recipient = reveal("p2")
        assertEquals(6, (recipient["bardicDie"] as Map<*, *>)["sides"])
        faces.add(6)
        val failed = order("STRIKE:resident:opening")
        val offer = failed["bardicOffer"] as Map<*, *>
        assertEquals("ATTACK", offer["kind"])
        assertEquals(6, offer["roll"])
        assertTrue(faces.isEmpty())
        saved()
        faces.add(6)
        val decision = cmd(CampaignVerb.BARDIC_DECISION, mapOf("use" to true))
        val resolved = run(decision)
        revision++
        assertEquals(resolved, run(decision))
        assertFalse(resolved.containsKey("bardicDie"))
        assertEquals(true, (resolved["battle"] as Map<*, *>)["hit"])
        assertEquals(1, saved().actors.getValue("p2").resources.single { it.pool == Pool.REACTION }.left)
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun declinePreservesDieAndDoesNotRollOrSpendReaction() {
        startBattle()
        send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        order("END_TURN")
        reveal("p2")
        faces.add(1)
        assertTrue(order("STRIKE:resident:opening").containsKey("bardicOffer"))
        val declined = send(CampaignVerb.BARDIC_DECISION, mapOf("use" to false))
        assertTrue(declined.containsKey("bardicDie"))
        assertEquals(false, (declined["battle"] as Map<*, *>)["hit"])
        assertTrue(faces.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BARDIC_DECISION, mapOf("use" to true)) }
        saved()
    }
}
