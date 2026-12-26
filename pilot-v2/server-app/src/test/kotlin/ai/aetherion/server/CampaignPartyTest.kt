package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPartyTest : CampaignPartyFixture() {
    @Test
    fun aResidentDroppedWhileRetreatingCannotIssueAnotherOrder() {
        assemble(1, strength = 16)
        faces.addAll(listOf(1, 20))
        invite("resident:second")
        npc("RETREAT:p1")
        faces.add(19)
        val reaction = cmd(CampaignVerb.REACT, mapOf("accept" to true))
        val resolved = send(CampaignVerb.REACT, mapOf("accept" to true))
        assertEquals(0, saved().residents.memories.getValue(ResidentKey.OPENING).health.hp)
        assertEquals("resident:second", (resolved["battle"] as Map<*, *>)["acting"])
        assertEquals(resolved, run(reaction))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun twoReactionsSurviveBothCurtainsAndAnotherEveningWithoutMovingEarly() {
        assemble(3)
        val before = saved().actors.getValue("p3")
        invite("resident:second")
        reveal("p2")
        join()
        reveal("p3")
        assertNull(saved().party)
        faces.addAll(listOf(15, 11, 20))
        send(CampaignVerb.CONFIRM, mapOf("join" to false))
        val start = reveal("p1")
        assertEquals(3, requireNotNull(saved().party).initiative.size)
        assertEquals("resident:opening", (start["battle"] as Map<*, *>)["acting"])
        val paused = npc("RETREAT:p1")
        assertEquals(true, (paused["battle"] as Map<*, *>)["reaction"])
        val first = saved()
        val curtain = send(CampaignVerb.REACT, mapOf("accept" to false))
        assertEquals(curtain, run())
        val second = reveal("p2")
        assertEquals(true, (second["battle"] as Map<*, *>)["reaction"])
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(second + ("revision" to revision), continued)
        assertEquals(continued, run())
        assertEquals(first.actors, saved().actors)
        faces.add(19)
        val retry = cmd(CampaignVerb.REACT, mapOf("accept" to true))
        val moved = send(CampaignVerb.REACT, mapOf("accept" to true))
        assertEquals(moved, run(retry))
        assertEquals(10, (moved["battle"] as Map<*, *>)["distance"])
        verifySpend(before)
    }

    private fun verifySpend(outsider: ActorRuntimeState) {
        val now = saved()
        assertEquals(outsider, now.actors["p3"])
        assertEquals(1, now.actors.getValue("p1").resources.single { it.pool == Pool.REACTION }.left)
        assertEquals(0, now.actors.getValue("p2").resources.single { it.pool == Pool.REACTION }.left)
        assertTrue(now.residents.memories.values.all { it.fought == setOf("p1", "p2") })
        assertEquals(3, now.residents.memories.getValue(ResidentKey.OPENING).health.hp)
        assertTrue(faces.isEmpty())
        val next = npc("END_TURN")
        assertEquals("resident:second", (next["battle"] as Map<*, *>)["acting"])
        npc("END_TURN")
        assertEquals("p1", (reveal("p1")["battle"] as Map<*, *>)["acting"])
    }

    @Test
    fun onlyExplicitTargetConsumesOneSlotAndHealsTheNeighbour() {
        assemble(cast = true)
        invite()
        reveal("p2")
        faces.addAll(listOf(14, 10, 20, 19))
        val first = join()
        assertEquals("npc", (first["battle"] as Map<*, *>)["next"])
        npc("STRIKE:p2")
        val hurt = saved().actors.getValue("p2")
        assertEquals(hurt.maxHp - 1, hurt.currentHp)
        npc("END_TURN")
        val turn = reveal("p1")
        faces.addAll(listOf(3, 4))
        action = "CURE:p2"
        val question = say("Я не буду лечить соседа")
        assertEquals(turn["battle"], question["battle"])
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "CURE:p3")) }
        val cast = cmd(CampaignVerb.BATTLE, mapOf("order" to "CURE:p2"))
        val healed = send(CampaignVerb.BATTLE, mapOf("order" to "CURE:p2"))
        assertEquals(healed, run(cast))
        assertEquals(1, (healed["battle"] as Map<*, *>)["healed"])
        val state = saved()
        assertEquals(hurt.maxHp, state.actors.getValue("p2").currentHp)
        assertEquals(1, state.actors.getValue("p1").slots.single().used)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun rejectedRallyAndUnknownTacticLeaveNoPartialState() {
        assemble(1)
        val intent = say("Я вызываю Дину")
        val start = listOf("resident:opening")
        listOf(start, start + start, start + "p1", start + "resident:ghost").forEach {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, mapOf("speed" to 30, "opponents" to it)) }
        }
        assertEquals(intent, run())
        faces.addAll(listOf(1, 20))
        val turn = send(CampaignVerb.CONFIRM, mapOf("speed" to 30, "opponents" to start + "resident:second"))
        assertThrows(StorageFailure.Unavailable::class.java) { npc("STRIKE:p4") }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN")) }
        assertEquals(turn, run())
        assertTrue(faces.isEmpty())
    }
}
