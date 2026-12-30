package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyTacticsTest : PartyTacticsFixture() {
    @Test
    fun npcStartsWithAnEmptyCurrentTurnHistoryAndUnchangedLegalChoices() {
        start()
        val legal = (run()["battle"] as Map<*, *>)["legal"]
        npc("END_TURN")
        val request = requests.last()
        assertEquals(trialJson.valueToTree<JsonNode>(legal), request["battle"]["legal"])
        assertTrue(request["turnHistory"]["decisions"].isEmpty)
        assertEquals("resident:opening", request["turnHistory"]["actor"].asText())
        assertEquals(0, request["turnHistory"]["earlierDecisions"].asInt())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun stepOccursOnlyAfterBothDeclinesAndActionRemainsInHistory() {
        start()
        faces.add(19)
        npc("STRIKE:p2")
        npc("RETREAT:p1")
        reveal("p1")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        reveal("p2")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        npc("END_TURN")
        val steps = requests.last()["turnHistory"]["decisions"]
        assertEquals(listOf("STRIKE:p2", "RETREAT:p1", "DECLINE", "DECLINE"), steps.map { it["order"].asText() })
        assertEquals(listOf(false, false, false, true), steps.map { it["moved"].asBoolean() })
        assertEquals(listOf(5.0, 5.0, 5.0, 10.0), steps.map { it["position"]["x"].asDouble() })
        assertEquals(listOf("p1", "p2"), steps.drop(2).map { it["owner"].asText() })
        assertEquals(1, steps.first()["damage"].asInt())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun threeEmptyRoundTripsAreVisibleAsActualRevisitsIncludingAllSixDeclines() {
        start()
        val history = withParty { engine, game, initial ->
            faces.add(19)
            var result = engine.group.act(game, initial, "STRIKE:p2")
            repeat(3) {
                result = engine.group.act(game, result, "RETREAT:p1")
                assertEquals(listOf("ACCEPT", "DECLINE"), result.legal)
                result = engine.group.act(game, result, "DECLINE")
                assertEquals(listOf("ACCEPT", "DECLINE"), result.legal)
                result = engine.group.act(game, result, "DECLINE")
                assertTrue("APPROACH:p1" in result.legal)
                result = engine.group.act(game, result, "APPROACH:p1")
            }
            val restored = engine.group.resume(game, result.journal)
            assertEquals(result, restored)
            trialJson.valueToTree<JsonNode>(PartyTactics.history(restored))
        }
        val steps = history["decisions"]
        assertEquals(13, steps.size())
        assertEquals(6, steps.count { it["order"].asText() == "DECLINE" })
        assertEquals(3, steps.count { it["order"].asText() == "APPROACH:p1" && it["revisited"].asBoolean() })
        assertEquals(6, steps.count { it["moved"].asBoolean() })
        assertEquals(2, history["visitedPositions"].size())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun reactionDamageIsVisibleAndDoesNotBanReturningToAnEarlierSquare() {
        start()
        npc("RETREAT:p1")
        reveal("p1")
        faces.add(19)
        send(CampaignVerb.REACT, mapOf("accept" to true))
        reveal("p2")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        npc("APPROACH:p1")
        val steps = requests.last()["turnHistory"]["decisions"]
        assertEquals("ACCEPT", steps[1]["order"].asText())
        assertEquals(1, steps[1]["damage"].asInt())
        assertEquals("APPROACH:p1", requireNotNull(saved().party).decisions.last().key)
        assertTrue(faces.isEmpty())
    }
}
