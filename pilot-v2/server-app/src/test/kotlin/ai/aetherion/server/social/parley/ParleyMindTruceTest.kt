package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ParleyMindTruceTest : ParleyMindFixture() {
    @Test
    fun exactDcPeaceInDuelEndsTheFightOnlyAfterTheFightersChoice() {
        veteranBattle(peace = true)
        val paused = pauseMind("Дина, предлагаю прекратить бой.")
        assertEquals(true, section(paused, "parleyMind")["ceasefire"])
        assertTrue(saved().parleys?.attempts.isNullOrEmpty())
        val calls = modelCalls.toList()
        faces.add(6)
        val result = mind(true)
        assertEquals(true, section(result, "battle")["ended"])
        assertEquals("TRUCE", section(result, "battle")["outcome"])
        assertEquals(1, saved().parleys?.attempts?.size)
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun partyMindSuccessStillRequiresAlliesOwnConsentAndHidesTheInitiatorsResult() {
        veteranBattle(party = true, peace = true)
        val ally = saved().actors.getValue("p2")
        pauseMind("Дина, предлагаю прекратить бой.")
        val calls = modelCalls.toList()
        faces.add(6)
        val closed = mind(true)
        assertEquals(setOf("phase", "revision", "seat"), closed.keys)
        assertFalse(closed.toString().contains(agreement))
        assertFalse(closed.toString().contains(refusal))
        assertEquals(ally, saved().actors.getValue("p2"))
        val vote = reveal("p2")
        assertEquals("TRUCE_VOTE", section(vote, "parley")["kind"])
        assertNull(vote["parleyMind"])
        assertNull(vote["parleyMindResult"])
        assertFalse(vote.toString().contains(refusal))
        send(CampaignVerb.CONFIRM)
        val result = reveal("p1")
        assertEquals("TRUCE", section(result, "battle")["outcome"])
        assertEquals(1, pool(result, "SECOND_WIND"))
        assertEquals(ally.resources, saved().actors.getValue("p2").resources)
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun allyVetoPreservesPaidInfluenceAndOriginalInitiativeAfterSuccessfulBoost() {
        veteranBattle(party = true, peace = true)
        pauseMind("Дина, предлагаю прекратить бой.")
        faces.add(6)
        mind(true)
        val calls = modelCalls.toList()
        reveal("p2")
        send(CampaignVerb.CANCEL)
        val view = reveal("p1")
        assertEquals("p1", section(view, "battle")["next"])
        assertEquals(false, section(view, "battle")["canAct"])
        assertEquals(false, section(view, "battle")["ended"])
        assertNull(view["parleyMindResult"])
        assertEquals(1, pool(view, "SECOND_WIND"))
        assertEquals(1, saved().parleys?.attempts?.size)
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
    }
}
