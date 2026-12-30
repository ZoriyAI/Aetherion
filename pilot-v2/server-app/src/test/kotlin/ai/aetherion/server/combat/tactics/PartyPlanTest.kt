package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyPlanTest : PartyTacticsFixture() {
    @Test
    fun twoDeclinesAndRestartFinishOnlyTheDeclaredPlanOnce() {
        start()
        faces.add(19)
        npc("STRIKE:p2")
        val curtain = npc("RETREAT_AND_END:p1")
        assertEquals(setOf("seat", "phase", "revision"), curtain.keys)
        reveal("p1")
        val decline = cmd(CampaignVerb.REACT, mapOf("accept" to false))
        val second = send(CampaignVerb.REACT, mapOf("accept" to false))
        assertEquals(second, run(decline))
        assertThrows(StorageFailure.Conflict::class.java) { run(decline.copy(seat = "p2")) }
        val changed = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(mapOf("accept" to true))
        assertThrows(StorageFailure.Conflict::class.java) { run(decline.copy(input = changed)) }
        reveal("p2")
        assertThrows(StorageFailure.Conflict::class.java) { run(decline) }
        send(CampaignVerb.REACT, mapOf("accept" to false))
        val before = saved()
        assertFalse("tacticalPlan" in trialJson.writeValueAsString(run()))
        val finish = cmd(CampaignVerb.NPC_STEP)
        val after = npc("APPROACH:p1")
        assertEquals(after, run(finish))
        val journal = requireNotNull(saved().party)
        assertEquals(2, requests.size)
        assertEquals(listOf("STRIKE:p2", "RETREAT:p1", "DECLINE", "DECLINE", "END_TURN"), journal.decisions.map { it.key })
        assertEquals(requireNotNull(before.party).decisions, journal.decisions.dropLast(1))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun spentReactionEvenOnAMissInvalidatesTheFollowUp() {
        start()
        faces.add(19)
        npc("STRIKE:p2")
        npc("RETREAT_AND_END:p1")
        reveal("p1")
        faces.add(1)
        send(CampaignVerb.REACT, mapOf("accept" to true))
        reveal("p2")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        npc("APPROACH:p1")
        assertEquals(3, requests.size)
        assertEquals("APPROACH:p1", requireNotNull(saved().party).decisions.last().key)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun aHeroNeverGetsAnAutoEndAndAnNpcCannotInventAPlanForAnUnavailableStep() {
        start()
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { npc("RETREAT_AND_END:p4") }
        assertEquals(before, saved())
        npc("END_TURN")
        reveal("p1")
        action = "RETREAT_AND_END:resident:opening"
        say("Может, отступить?")
        assertEquals("END_TURN", requireNotNull(saved().party).decisions.single().key)
        assertTrue(saved().base.answer?.reply.orEmpty().contains("Уточните"))
    }
}
