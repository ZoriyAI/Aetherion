package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyTacticsBoundaryTest : PartyTacticsFixture() {
    @Test
    fun anotherNpcInTheSameRoundReceivesOnlyItsOwnTurn() {
        assemble(1)
        faces.addAll(listOf(1, 20))
        invite("resident:second")
        npc("DISENGAGE")
        npc("END_TURN")
        npc("END_TURN")
        val history = requests.last()["turnHistory"]
        assertEquals("resident:second", history["actor"].asText())
        val request = requests.last()
        val battle = request["battle"]
        val active = battle["members"].single { it["id"] == battle["acting"] }
        assertEquals(active["name"], request["person"])
        assertEquals(active["name"], battle["person"])
        assertEquals(1, history["round"].asInt())
        assertTrue(history["decisions"].isEmpty)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun playerInterpretationHasNoPrivateTurnHistoryOrMovementPolicy() {
        assemble(1)
        faces.addAll(listOf(20, 1))
        invite("resident:second")
        val before = saved()
        val legal = withParty { _, _, current -> current.legal }
        action = "RETREAT:resident:opening"
        say("Я отступаю от противника")
        assertFalse(requests.last().has("turnHistory"))
        assertEquals(legal, requests.last()["battle"]["legal"].map { it.asText() })
        assertEquals(before.party, saved().party)
        assertEquals(before.actors, saved().actors)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun npcReactionSeesTheMovingHeroesTurnWithoutAnInventedCompletedStep() {
        assemble()
        invite()
        reveal("p2")
        faces.addAll(listOf(20, 10, 1))
        join()
        reveal("p1")
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT:resident:opening"))
        npc("DECLINE")
        val request = requests.last()
        val history = request["turnHistory"]
        assertTrue(request["battle"]["reaction"].asBoolean())
        assertEquals(listOf("ACCEPT", "DECLINE"), request["battle"]["legal"].map { it.asText() })
        assertEquals("p1", history["actor"].asText())
        assertEquals(1, history["decisions"].size())
        assertEquals("RETREAT:resident:opening", history["decisions"][0]["order"].asText())
        assertFalse(history["decisions"][0]["moved"].asBoolean())
        assertEquals(0.0, history["decisions"][0]["position"]["x"].asDouble())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun theSameNpcNextRoundDoesNotInheritItsPreviousTurnVisits() {
        assemble(1)
        faces.addAll(listOf(1, 20))
        invite("resident:second")
        npc("DISENGAGE")
        npc("RETREAT:p1")
        npc("END_TURN")
        npc("END_TURN")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        npc("END_TURN")
        val history = requests.last()["turnHistory"]
        assertEquals("resident:opening", history["actor"].asText())
        assertEquals(2, history["round"].asInt())
        assertTrue(history["decisions"].isEmpty)
        assertEquals(1, history["visitedPositions"].size())
        assertEquals(10.0, history["start"]["x"].asDouble())
        assertTrue(faces.isEmpty())
    }
}
