package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ParleyMindPartyTest : ParleyMindFixture() {
    @Test
    fun exactDcInPartySpendsOnlyInitiatorsWindAndKeepsTheBattleGoing() {
        veteranBattle(party = true)
        val ally = saved().actors.getValue("p2")
        val paused = pauseMind()
        assertPrivateWindow(paused)
        assertEquals(0, pool(paused, "ACTION"))
        assertEquals(1, pool(paused, "BONUS_ACTION"))
        assertEquals(1, pool(paused, "REACTION"))
        val calls = modelCalls.toList()
        faces.add(6)
        val operation = cmd(CampaignVerb.TACTICAL_MIND, mapOf("use" to true))
        val result = mind(true)
        assertEquals(mapOf("face" to 6, "total" to 15, "dc" to 15, "spent" to true), result["parleyMindResult"])
        assertEquals(1, pool(result, "SECOND_WIND"))
        assertEquals(false, section(result, "battle")["ended"])
        assertEquals(false, section(result, "battle")["canAct"])
        assertEquals(ally, saved().actors.getValue("p2"))
        assertEquals(true, saved().parleys?.attempts?.single()?.agreed)
        assertEquals(result, run(operation))
        assertEquals(result, run())
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val curtain = run()
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        val next = reveal("p2")
        assertNull(next["parleyMind"])
        assertNull(next["parleyMindResult"])
        assertEquals(2, pool(next, "SECOND_WIND"))
        assertFalse(next.toString().contains(refusal))
    }

    @Test
    fun partyDeclineKeepsTheOriginalDiceAndNeverConsumesTheQueuedD10() {
        veteranBattle(party = true)
        pauseMind()
        val calls = modelCalls.toList()
        faces.add(9)
        val result = mind(false)
        assertEquals(2, pool(result, "SECOND_WIND"))
        assertEquals(listOf(10), section(result, "battle")["dice"])
        assertEquals(false, section(result, "battle")["canAct"])
        assertEquals(false, saved().parleys?.attempts?.single()?.agreed)
        assertTrue(result["answer"].toString().contains(refusal))
        assertEquals(listOf(9), faces.toList())
        assertEquals(calls, modelCalls)
    }

    @Test
    fun partyFailedBoostCostsNoWindAndCannotBeAppliedASecondTime() {
        veteranBattle(party = true)
        pauseMind()
        val calls = modelCalls.toList()
        faces.add(5)
        val operation = cmd(CampaignVerb.TACTICAL_MIND, mapOf("use" to true))
        val result = mind(true)
        assertEquals(mapOf("face" to 5, "total" to 14, "dc" to 15, "spent" to false), result["parleyMindResult"])
        assertEquals(2, pool(result, "SECOND_WIND"))
        assertEquals(false, saved().parleys?.attempts?.single()?.agreed)
        assertEquals(result, run(operation))
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        assertRejected(CampaignVerb.TACTICAL_MIND, mapOf("use" to true))
    }
}
