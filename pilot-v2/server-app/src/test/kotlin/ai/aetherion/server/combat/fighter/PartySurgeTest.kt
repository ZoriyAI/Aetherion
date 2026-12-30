package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartySurgeTest : CampaignSurgeFixture() {
    @Test
    fun explicitPartyOrderChangesOnlyItsOwnerAndExtraSurvivesCampaignReplay() {
        prepare(party = true)
        val ally = saved().actors.getValue("p2")
        assertTrue("ACTION_SURGE" in legal())
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "ACTION_SURGE"))
        val surged = order("ACTION_SURGE")
        assertEquals(ally, saved().actors.getValue("p2"))
        assertEquals(true, section(surged, "battle")["surgeAction"])
        assertEquals(0, stock(surged)["left"])
        assertEquals(surged, run(command))
        assertEquals(surged, run())
        val journal = requireNotNull(saved().party)
        assertEquals("ACTION_SURGE", journal.decisions.last().key)
        assertTrue(journal.decisions.last().rolls.isEmpty())
        val first = order("DISENGAGE")
        assertEquals(1, projected("ACTION", first)["left"])
        assertFalse(section(first, "battle").containsKey("surgeAction"))
        val second = order("DODGE")
        assertEquals(0, projected("ACTION", second)["left"])
        assertEquals(ally, saved().actors.getValue("p2"))
        assertRejected(mapOf("order" to "DISENGAGE"))
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun handoffDoesNotExposeOrTransferTheExtraAndNpcTacticCannotSpendIt() {
        prepare(party = true)
        order("DISENGAGE")
        assertTrue("ACTION_SURGE" in legal())
        order("ACTION_SURGE")
        val before = saved()
        val forged = cmd(CampaignVerb.BATTLE, mapOf("order" to "ACTION_SURGE")).copy(seat = "p2")
        assertThrows(IllegalArgumentException::class.java) { run(forged) }
        assertEquals(before, saved())
        val curtain = order("END_TURN")
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertEquals(curtain, run())
        val ally = reveal("p2")
        assertFalse(section(ally, "battle").containsKey("surgeAction"))
        assertFalse("ACTION_SURGE" in legal(ally))
        assertRejected()
        order("END_TURN")
        assertEquals("npc", section(run(), "battle")["next"])
        assertFalse("ACTION_SURGE" in legal())
        val npcTurn = saved()
        val dice = faces.toList()
        assertThrows(StorageFailure.Unavailable::class.java) { npc("ACTION_SURGE") }
        assertEquals(npcTurn, saved())
        assertEquals(dice, faces.toList())
        npc("END_TURN")
        val returned = reveal("p1")
        assertEquals(0, stock(returned)["left"])
        assertFalse(section(returned, "battle").containsKey("surgeAction"))
        assertRejected()
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun spontaneousInfluenceAfterRegularActionConsumesExtraWithoutAnotherActionOrDie() {
        prepare(party = true)
        order("DISENGAGE")
        order("ACTION_SURGE")
        action = "PARLEY:resident:opening"
        willing = true
        val proposed = say("Дина, покажи нам документы.")
        assertEquals(false, section(proposed, "parley")["ceasefire"])
        assertEquals(0, stock(proposed)["left"])
        val command = cmd(CampaignVerb.CONFIRM)
        val heard = send(CampaignVerb.CONFIRM)
        assertEquals(0, projected("ACTION", heard)["left"])
        assertFalse(section(heard, "battle").containsKey("surgeAction"))
        assertEquals(false, section(heard, "battle")["canAct"])
        assertEquals(false, section(heard, "battle")["ended"])
        assertTrue((heard["answer"] as Narration).reply.contains("Покажу документы."))
        assertEquals(heard, run(command))
        assertEquals(heard, run())
        assertRejected(mapOf("order" to "DISENGAGE"))
        assertTrue(faces.isEmpty())
        saved()
    }
}
