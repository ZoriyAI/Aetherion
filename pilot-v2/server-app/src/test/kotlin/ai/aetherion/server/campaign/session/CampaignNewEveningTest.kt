package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignNewEveningTest : CampaignRuntimeFixture() {
    private fun history(): List<CampaignEvent> {
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        return events
    }

    @Test
    fun newEveningKeepsInterruptedTurnAndRetryDoesNotCreateAnotherBoundary() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val paused = send(CampaignVerb.NPC_STEP)
        assertEquals(true, (paused["battle"] as Map<*, *>)["reaction"])
        val before = CampaignChronicle.restore(history())
        faces.add(17)
        val command = cmd(CampaignVerb.CONTINUE)
        val current = send(CampaignVerb.CONTINUE)
        assertEquals(paused + ("revision" to revision), current)
        assertEquals(current, run())
        assertEquals(current, run(command))
        assertThrows(StorageFailure.Conflict::class.java) { run(command.copy(operation = "f".repeat(32))) }
        val after = CampaignChronicle.restore(history())
        val expected = before.copy(sessionContext = SessionContext(revision, before.minute))
        val restored = after.base.copy(receipts = before.base.receipts, lastDigest = before.base.lastDigest)
        assertEquals(expected, after.copy(base = restored))
        assertEquals(1, history().count { it.verb == "CONTINUE" })
        val moved = send(CampaignVerb.REACT, mapOf("accept" to true))
        val battle = moved["battle"] as Map<*, *>
        assertEquals(5, battle["distance"])
        assertEquals("NPC_DOWN", battle["outcome"])
        assertEquals(emptyList<Int>(), faces.toList())
        assertEquals(moved, run())
    }

    @Test
    fun missedReactionInNextEveningResumesTheSameMovementOnlyOnce() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(1, 20, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.NPC_STEP)
        send(CampaignVerb.CONTINUE)
        val react = cmd(CampaignVerb.REACT, mapOf("accept" to true))
        val moved = run(react)
        assertEquals(moved, run(react))
        assertEquals(moved, run())
        val battle = moved["battle"] as Map<*, *>
        assertEquals(false, battle["hit"])
        assertEquals(10, battle["distance"])
        assertEquals(emptyList<Int>(), faces.toList())
    }

    @Test
    fun onlyActivePlayerMayStartAnotherEveningWithAnEmptyCommandDuringPlay() {
        send(CampaignVerb.CREATE, group)
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONTINUE)) }
        send(CampaignVerb.ACCEPT)
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONTINUE).copy(seat = "p2")) }
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONTINUE, mapOf("minute" to 999))) }
        val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONTINUE)) }
        assertEquals(curtain, run())
        assertEquals(0, history().count { it.verb == "CONTINUE" })
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.CONTINUE)
        assertEquals("p2", run()["seat"])
        assertEquals("CONTINUE", history().last().verb)
    }
}
