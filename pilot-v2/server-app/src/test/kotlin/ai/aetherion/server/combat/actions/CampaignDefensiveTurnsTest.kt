package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignDefensiveTurnsTest : CampaignPartyFixture() {
    private fun turn(key: String) = send(CampaignVerb.BATTLE, mapOf("order" to key))

    private fun Map<String, Any?>.battle() = get("battle") as Map<*, *>

    private fun Map<String, Any?>.left() = (battle()["movementLeft"] as Number).toDouble()

    private fun open() {
        assemble()
        invite()
        reveal("p2")
        faces.addAll(listOf(20, 12, 1))
        join()
        reveal("p1")
    }

    private fun openFourSeats(): Map<String, Any?> {
        assemble(4)
        invite()
        for (seat in listOf("p2", "p3", "p4")) {
            reveal(seat)
            if (seat == "p4") faces.addAll(listOf(20, 16, 12, 8, 1))
            join()
        }
        return reveal("p1")
    }

    @Test
    fun fourSeatsDodgeOnlyUntilOwnTurnAndReplayTheActualPairOfDice() {
        val start = openFourSeats()
        assertTrue("DODGE" in start.battle()["legal"] as List<*>)
        action = "DODGE"
        assertEquals(start["battle"], say("Хочу уклониться")["battle"])
        val receipt = cmd(CampaignVerb.BATTLE, mapOf("order" to "DODGE"))
        val dodged = turn("DODGE")
        assertEquals(dodged, run(receipt))
        assertEquals(listOf("p1"), dodged.battle()["dodging"])
        assertEquals(30.0, dodged.left())
        assertEquals(false, dodged.battle()["canAct"])
        assertThrows(IllegalArgumentException::class.java) { turn("DASH") }
        for (seat in listOf("p2", "p3", "p4")) {
            turn("END_TURN")
            val next = reveal(seat)
            assertEquals(listOf("p1"), next.battle()["dodging"])
        }
        turn("END_TURN")
        assertEquals(CampaignPhase.PLAY, run()["phase"])
        faces.addAll(listOf(20, 1))
        val attack = npc("STRIKE:p1")
        assertEquals(false, attack.battle()["hit"])
        assertEquals(listOf(20, 1), attack.battle()["dice"])
        assertEquals(attack, run())
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(attack["battle"], continued["battle"])
        assertEquals(CampaignPhase.HANDOFF, npc("END_TURN")["phase"])
        val next = reveal("p1")
        assertEquals("p1", next.battle()["acting"])
        assertNull(next.battle()["dodging"])
        assertEquals(1, saved().actors.getValue("p1").resources.single { it.pool == Pool.ACTION }.left)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun dashStillOpensOpportunityWindowAndDoesNotSpendTwice() {
        open()
        assertTrue("DASH" in run().battle()["legal"] as List<*>)
        assertThrows(IllegalArgumentException::class.java) { turn("DASH:p2") }
        val receipt = cmd(CampaignVerb.BATTLE, mapOf("order" to "DASH"))
        val dash = turn("DASH")
        assertEquals(60.0, dash.left())
        assertEquals(dash, run(receipt))
        assertEquals(false, dash.battle()["canAct"])
        assertThrows(IllegalArgumentException::class.java) { turn("DODGE") }
        val window = turn("RETREAT:resident:opening")
        assertEquals(true, window.battle()["reaction"])
        assertNull(window.battle()["movementLeft"])
        assertEquals(window, run())
        faces.add(1)
        val step = npc("ACCEPT")
        assertEquals(55.0, step.left())
        assertEquals(10, step.battle()["distance"])
        assertEquals(step, run())
        assertTrue(faces.isEmpty())
        assertFalse("DASH" in step.battle()["legal"] as List<*>)
        assertEquals(0, saved().actors.getValue("p1").resources.single { it.pool == Pool.ACTION }.left)
    }
}
