package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The campaign boundary records raw grid orders and restores their exact single execution. */
internal class PartyGridMovementReplayTest : CampaignSurgeFixture() {
    @Test
    fun rawDirectionPersistsAcrossRetryAndReloadWhileForgedTargetsAndOccupiedCellsAreAtomic() {
        prepare(party = true, veteran = false)
        assertTrue("STEP_N" in legal())
        assertFalse("STEP_E" in legal())
        val projected = (section(run(), "battle")["stepOptions"] as List<*>).map { it as Map<*, *> }
        assertEquals(legal().filter { it in gridOrderKeys }.toSet(), projected.map { it["order"] }.toSet())
        assertEquals(
            mapOf("order" to "STEP_N", "cost" to 5, "reactors" to emptyList<String>()),
            projected.single {
                it["order"] == "STEP_N"
            },
        )
        assertEquals(listOf("resident:opening"), projected.single { it["order"] == "STEP_W" }["reactors"])
        assertRejected(mapOf("order" to "STEP_E"))
        assertRejected(mapOf("order" to "STEP_N:p2"))
        assertRejected(mapOf("order" to "STEP_UP"))
        val ally = saved().actors.getValue("p2")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "STEP_N"))
        val moved = order("STEP_N")
        assertEquals(moved, run(command))
        assertEquals(moved, run())
        val journal = requireNotNull(saved().party)
        assertEquals("STEP_N", journal.decisions.last().key)
        assertTrue(journal.decisions.last().rolls.isEmpty())
        assertEquals(ally, saved().actors.getValue("p2"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun gridDepartureAndResidentDeclineReplayWithoutAnEarlyCrossingOrAnotherDie() {
        prepare(party = true, veteran = false)
        val before = saved().actors.getValue("p1")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "STEP_W"))
        val paused = order("STEP_W")
        assertEquals(true, section(paused, "battle")["reaction"])
        assertFalse(legal(paused).any { it in gridOrderKeys })
        assertFalse(section(paused, "battle").containsKey("stepOptions"))
        assertEquals(before.point, saved().actors.getValue("p1").point)
        assertEquals(paused, run(command))
        assertEquals(paused, run())
        val moved = npc("DECLINE")
        assertEquals(false, section(moved, "battle")["reaction"])
        assertEquals(moved, run())
        val journal = requireNotNull(saved().party)
        assertEquals(listOf("STEP_W", "DECLINE"), journal.decisions.map { it.key })
        assertTrue(journal.decisions.all { it.rolls.isEmpty() })
        assertEquals(before.movementLeft - 5.0, saved().actors.getValue("p1").movementLeft)
        assertTrue(faces.isEmpty())
    }
}
