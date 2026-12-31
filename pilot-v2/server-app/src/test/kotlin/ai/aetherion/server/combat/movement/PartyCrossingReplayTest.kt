package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Campaign replay preserves both legs, their resident reaction boundary and the raw crossing key. */
internal class PartyCrossingReplayTest : CampaignSurgeFixture() {
    @Test
    fun projectedCrossingsNameTheirAllyAndReplayTheExactChosenRouteOnce() {
        prepare(party = true, veteran = false)
        val battle = section(run(), "battle")
        val crossing = (battle["crossOptions"] as List<*>).map { it as Map<*, *> }
        assertEquals(legal().filter { (it as String).startsWith("CROSS_") }.toSet(), crossing.map { it["order"] }.toSet())
        assertEquals(
            mapOf("order" to "CROSS_S_E", "via" to "p2", "cost" to 10, "reactors" to emptyList<String>()),
            crossing.single { it["order"] == "CROSS_S_E" },
        )
        assertEquals(
            mapOf("order" to "CROSS_S_S", "via" to "p2", "cost" to 10, "reactors" to listOf("resident:opening")),
            crossing.single { it["order"] == "CROSS_S_S" },
        )
        val steps = (battle["stepOptions"] as List<*>).map { it as Map<*, *> }
        assertFalse(steps.any { (it["order"] as String).startsWith("CROSS_") })
        for (key in listOf("CROSS_E_E", "CROSS_N_N", "CROSS_S_N", "CROSS_S_NE", "CROSS_S_E:p2", "CROSS_UP_E")) {
            assertRejected(mapOf("order" to key))
        }
        val before = saved().actors.getValue("p1")
        val ally = saved().actors.getValue("p2")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "CROSS_S_E"))
        val moved = order("CROSS_S_E")
        assertEquals(moved, run(command))
        assertEquals(moved, run())
        val after = saved()
        assertEquals(RuntimePoint(5.0, 5.0, 0.0), after.actors.getValue("p1").point)
        assertEquals(before.movementLeft - 10.0, after.actors.getValue("p1").movementLeft)
        assertEquals(ally, after.actors.getValue("p2"))
        val journal = requireNotNull(after.party)
        assertEquals("CROSS_S_E", journal.decisions.last().key)
        assertTrue(journal.decisions.last().rolls.isEmpty())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun secondLegSuspensionReloadAndResidentDeclinePreserveOrderedPaymentAndAlly() {
        prepare(party = true, veteran = false)
        val before = saved().actors.getValue("p1")
        val ally = saved().actors.getValue("p2")
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "CROSS_S_S"))
        val waiting = order("CROSS_S_S")
        val battle = section(waiting, "battle")
        assertEquals(true, battle["reaction"])
        assertFalse(legal(waiting).any { (it as String).startsWith("CROSS_") })
        assertFalse(battle.containsKey("crossOptions"))
        assertFalse(battle.containsKey("stepOptions"))
        assertEquals(RuntimePoint(0.0, 5.0, 0.0), saved().actors.getValue("p1").point)
        assertEquals(before.movementLeft - 5.0, saved().actors.getValue("p1").movementLeft)
        assertEquals(ally, saved().actors.getValue("p2"))
        assertEquals(waiting, run(command))
        assertEquals(waiting, run())
        val moved = npc("DECLINE")
        assertEquals(false, section(moved, "battle")["reaction"])
        assertEquals(moved, run())
        val after = saved()
        assertEquals(RuntimePoint(0.0, 10.0, 0.0), after.actors.getValue("p1").point)
        assertEquals(before.movementLeft - 10.0, after.actors.getValue("p1").movementLeft)
        assertEquals(ally, after.actors.getValue("p2"))
        val journal = requireNotNull(after.party)
        assertEquals(listOf("CROSS_S_S", "DECLINE"), journal.decisions.map { it.key })
        assertTrue(journal.decisions.all { it.rolls.isEmpty() })
        assertTrue(faces.isEmpty())
    }

    @Test
    fun acceptingSecondLegReactionRecordsItsOnlyRollAcrossRetryAndReload() {
        prepare(party = true, veteran = false)
        val before = saved().actors.getValue("p1")
        order("CROSS_S_S")
        faces.add(15)
        val command = cmd(CampaignVerb.NPC_STEP)
        val moved = npc("ACCEPT")
        assertEquals(moved, run(command))
        assertEquals(moved, run())
        val after = saved()
        assertEquals(RuntimePoint(0.0, 10.0, 0.0), after.actors.getValue("p1").point)
        assertEquals(before.movementLeft - 10.0, after.actors.getValue("p1").movementLeft)
        val journal = requireNotNull(after.party)
        assertEquals(listOf("CROSS_S_S", "ACCEPT"), journal.decisions.map { it.key })
        assertTrue(journal.decisions.first().rolls.isEmpty())
        assertEquals(1, journal.decisions.last().rolls.size)
        assertTrue(faces.isEmpty())
    }
}
