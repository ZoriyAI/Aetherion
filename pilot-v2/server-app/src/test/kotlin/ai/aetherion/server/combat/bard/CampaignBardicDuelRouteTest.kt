package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Bounds the new-fight routing decision without changing solo commands or replay for unrelated capabilities. */
internal class CampaignBardicDuelRouteTest : CampaignPartyFixture() {
    private fun recipient(grant: Boolean): CampaignSessionV2 {
        assemble(cast = true)
        if (grant) send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        return saved()
    }

    @Test
    fun onlyAnUnexpiredDieOfTheActiveRecipientRequiresSharedField() {
        val state = recipient(grant = true)
        val original = state.bardicDice.getValue("p2")
        val expiryMinute = original.expiresAt / 60
        assertEquals(DuelRulesRoute.SHARED_FIELD, DuelRulesRoute.select(state))
        assertEquals(DuelRulesRoute.SHARED_FIELD, DuelRulesRoute.select(state.copy(minute = expiryMinute - 1)))
        assertEquals(DuelRulesRoute.DUEL, DuelRulesRoute.select(state.copy(minute = expiryMinute)))
        assertEquals(DuelRulesRoute.DUEL, DuelRulesRoute.select(state.copy(minute = expiryMinute + 1)))
        assertEquals(DuelRulesRoute.DUEL, DuelRulesRoute.select(state.copy(bardicDice = emptyMap())))
        val grantor = state.copy(base = state.base.copy(active = "p1"))
        assertEquals(DuelRulesRoute.DUEL, DuelRulesRoute.select(grantor))
        assertEquals(original, state.bardicDice["p2"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun noReceivedDieKeepsSoloInitiativeOrdersAndStoredJournal() {
        recipient(grant = false)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(20, 1))
        val confirm = cmd(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val started = run(confirm)
        revision++
        val combat = started["battle"] as Map<*, *>
        assertEquals(listOf(20, 1), combat["dice"])
        assertTrue("STRIKE" in (combat["legal"] as List<*>))
        assertFalse(combat.containsKey("members"))
        val before = saved()
        assertNotNull(before.battle)
        assertNull(before.party)
        assertEquals(started, run(confirm))
        assertEquals(started, run())
        assertEquals(before, saved())
        faces.add(6)
        val missed = send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
        assertEquals(false, (missed["battle"] as Map<*, *>)["hit"])
        val stored = saved()
        assertEquals(listOf(ThrownFace(20, 6)), requireNotNull(stored.battle).decisions.last().rolls)
        assertEquals(missed, run())
        assertEquals(stored, saved())
        assertNull(stored.party)
        assertTrue(faces.isEmpty())
    }
}
