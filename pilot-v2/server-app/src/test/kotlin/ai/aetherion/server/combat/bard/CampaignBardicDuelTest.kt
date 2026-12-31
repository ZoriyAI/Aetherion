package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises the public duel confirmation with an existing die, including SQLite reopen and command retry. */
internal class CampaignBardicDuelTest : CampaignPartyFixture() {
    /** The recipient has neither selected masteries nor spells, so the old dispatcher chose the solo reducer. */
    private fun startInspiredDuel(): Map<String, Any?> {
        assemble(cast = true)
        send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        assertFalse("p2" in saved().training || "p2" in saved().spells)
        assertTrue("p2" in saved().bardicDice)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(20, 1))
        val started = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertEquals(listOf(20, 1), (started["battle"] as Map<*, *>)["dice"])
        assertTrue(faces.isEmpty())
        return started
    }

    /** Adapts only the historical target-key format, so the red test reaches the same failed attack before the fix. */
    private fun failedAttack(): Map<String, Any?> {
        startInspiredDuel()
        val key = if (saved().party == null) "STRIKE" else "STRIKE:resident:opening"
        faces.add(6)
        val failed = send(CampaignVerb.BATTLE, mapOf("order" to key))
        assertEquals("ATTACK", (failed["bardicOffer"] as? Map<*, *>)?.get("kind"))
        assertTrue(faces.isEmpty())
        assertNotNull(saved().party)
        assertEquals(listOf(ThrownFace(20, 6)), requireNotNull(saved().party).decisions.last().rolls)
        return failed
    }

    @Test
    fun preGrantedDieCanChangeASoloMissWithoutAnotherD20OrDuplicatePayment() {
        failedAttack()
        val pending = saved()
        val spentAction = pending.actors.getValue("p2").resources.single { it.pool == Pool.ACTION }
        assertEquals(0, spentAction.left)
        faces.add(6)
        val command = cmd(CampaignVerb.BARDIC_DECISION, mapOf("use" to true))
        val resolved = run(command)
        revision++
        assertEquals(true, (resolved["battle"] as Map<*, *>)["hit"])
        assertFalse(resolved.containsKey("bardicDie"))
        val after = saved()
        assertEquals(listOf(ThrownFace(6, 6)), requireNotNull(after.party).decisions.last().rolls)
        assertEquals(spentAction, after.actors.getValue("p2").resources.single { it.pool == Pool.ACTION })
        assertEquals(resolved, run(command))
        assertEquals(resolved, run())
        assertEquals(after, saved())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val ended = npc("TRUCE")
        assertEquals(true, (ended["battle"] as Map<*, *>)["ended"])
        assertFalse("p2" in saved().bardicDice)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun decliningPreGrantedDieKeepsTheMissAndTheDieAcrossRetryAndReopen() {
        failedAttack()
        val pending = saved()
        val stored = pending.bardicDice.getValue("p2")
        val command = cmd(CampaignVerb.BARDIC_DECISION, mapOf("use" to false))
        val declined = run(command)
        revision++
        assertEquals(false, (declined["battle"] as Map<*, *>)["hit"])
        assertFalse(declined.containsKey("bardicOffer"))
        val after = saved()
        assertEquals(stored, after.bardicDice["p2"])
        assertTrue(requireNotNull(after.party).decisions.last().rolls.isEmpty())
        assertEquals(pending.actors.getValue("p2").resources, after.actors.getValue("p2").resources)
        assertEquals(declined, run(command))
        assertEquals(declined, run())
        assertEquals(after, saved())
        assertTrue(faces.isEmpty())
    }
}
