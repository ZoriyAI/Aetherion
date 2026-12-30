package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartySecondWindCampaignTest : PartyTacticsFixture() {
    @Test
    fun explicitOrderPersistsD10AndOnlyActingHeroSpendsWhileSpeechAndReplayDoNot() {
        assemble()
        invite()
        reveal("p2")
        faces.addAll(listOf(20, 10, 1))
        join()
        val start = reveal("p1")
        assertTrue("SECOND_WIND" in ((start["battle"] as Map<*, *>)["legal"] as List<*>))
        val ally = saved().actors.getValue("p2")
        action = "SECOND_WIND"
        val declined = say("Пока не использую Второе дыхание")
        assertEquals(start["battle"], declined["battle"])
        assertEquals(start["runtime"], declined["runtime"])
        assertFalse("Второе дыхание" in (declined["answer"] as Narration).reply)
        assertEquals(null, declined["parley"])
        val asked = say("Использую Второе дыхание")
        assertEquals(start["battle"], asked["battle"])
        assertTrue("Второе дыхание" in (asked["answer"] as Narration).reply)
        rejectAllyTarget()
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND"))
        faces.add(3)
        val healed = send(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND"))
        assertEquals(0, (healed["battle"] as Map<*, *>)["healed"])
        assertEquals(listOf(3), (healed["battle"] as Map<*, *>)["dice"])
        val state = saved()
        assertEquals(ally, state.actors.getValue("p2"))
        assertEquals(listOf(ThrownFace(10, 3)), requireNotNull(state.party).decisions.last().rolls)
        verifyActorSpend(state.actors.getValue("p1"))
        assertEquals(healed, run(command))
        assertEquals(healed, run())
        verifyLegacyReplay()
        assertTrue(faces.isEmpty())
    }

    private fun verifyActorSpend(actor: ActorRuntimeState) {
        assertEquals(1, actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(0, actor.resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertEquals(1, actor.resources.single { it.pool == Pool.SECOND_WIND }.left)
    }

    private fun verifyLegacyReplay() {
        withParty { engine, game, current ->
            assertEquals(current, engine.group.resume(game, current.journal))
            val legacy = current.journal.copy(
                challenge = current.journal.challenge.copy(
                    heroes = current.journal.challenge.heroes.map { entry ->
                        val resources = entry.initial.resources.filterNot { it.pool == Pool.SECOND_WIND }
                        entry.copy(initial = entry.initial.copy(resources = resources))
                    },
                ),
            )
            val restored = engine.group.resume(game, legacy)
            assertEquals(current.actors, restored.actors)
            assertEquals(current.frame, restored.frame)
            assertEquals(current.legal, restored.legal)
        }
    }

    private fun rejectAllyTarget() {
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND:p2"))
        }
        assertEquals(before, saved())
    }

    @Test
    fun spectatorNeverGetsToUseWindAndNpcTacticCannotSelectIt() {
        assemble(3)
        val spectator = saved().actors.getValue("p3")
        invite()
        reveal("p2")
        join()
        reveal("p3")
        faces.addAll(listOf(20, 10, 1))
        send(CampaignVerb.CONFIRM, mapOf("join" to false))
        reveal("p1")
        val heroTurn = saved()
        assertFalse(requireNotNull(heroTurn.party).challenge.heroes.any { it.initial.hero == "p3" })
        val forged = cmd(CampaignVerb.BATTLE, mapOf("order" to "SECOND_WIND")).copy(seat = "p3")
        assertThrows(IllegalArgumentException::class.java) { run(forged) }
        assertEquals(heroTurn, saved())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        reveal("p2")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val before = saved()
        val npcTurn = run()["battle"] as Map<*, *>
        assertEquals("npc", npcTurn["next"])
        assertFalse("SECOND_WIND" in (npcTurn["legal"] as List<*>))
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { npc("SECOND_WIND") }
        assertEquals(before, saved())
        assertEquals(spectator, saved().actors.getValue("p3"))
        npc("END_TURN")
        assertTrue(faces.isEmpty())
    }
}
