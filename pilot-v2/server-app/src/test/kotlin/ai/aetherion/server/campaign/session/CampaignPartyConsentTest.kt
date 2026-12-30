package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPartyConsentTest : CampaignPartyFixture() {
    @Test
    fun starterIsNotTheGmAndEachPlayerOwnsTheirInvitation() {
        assemble(4, starter = "p3")
        invite("resident:second", "resident:third")
        reveal("p1")
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONFIRM, mapOf("join" to false)).copy(seat = "p3")) }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, mapOf("join" to false, "speed" to 30)) }
        val optOut = cmd(CampaignVerb.CONFIRM, mapOf("join" to false))
        val handoff = send(CampaignVerb.CONFIRM, mapOf("join" to false))
        assertEquals(handoff, run(optOut))
        reveal("p2")
        join()
        val invitation = reveal("p4")
        assertEquals(invitation, run())
        assertNull(saved().party)
        assertThrows(StorageFailure.Conflict::class.java) { run(optOut) }
        faces.addAll(listOf(16, 12, 19, 3))
        val started = join()
        val battle = started["battle"] as Map<*, *>
        assertEquals("p4", battle["acting"])
        assertEquals(6, (battle["members"] as List<*>).size)
        assertEquals(4, (battle["dice"] as List<*>).size)
        assertFalse(trialJson.writeValueAsString(battle).contains("p1"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun aResidentExcludedFromTheDeclarationCannotBeSmuggledIntoTheGroup() {
        assemble()
        val offer = say("Вызываю Дина, но не Лев")
        val proposal = offer["activity"] as Map<*, *>
        val choices = proposal["group"] as Map<*, *>
        assertFalse(trialJson.writeValueAsString(choices).contains("resident:second"))
        val forged = mapOf("speed" to 30, "opponents" to listOf("resident:opening", "resident:second"))
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, forged) }
        assertEquals(offer, run())
        assertNull(saved().rally)
    }

    @Test
    fun optingOutAndEndingCombatDoNotMoveTheNonparticipantOrLosePriorResidentHp() {
        assemble()
        val outsider = saved().actors.getValue("p2")
        invite()
        reveal("p2")
        faces.addAll(listOf(19, 1, 18))
        send(CampaignVerb.CONFIRM, mapOf("join" to false))
        reveal("p1")
        send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE:resident:opening"))
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val end = npc("TRUCE")
        assertEquals("TRUCE", (end["battle"] as Map<*, *>)["outcome"])
        assertEquals(outsider, saved().actors["p2"])
        say("Вызываю Дину снова")
        faces.addAll(listOf(18, 2))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val again = saved()
        assertNull(again.party)
        assertEquals(3, again.battle?.residentHp)
        assertTrue(faces.isEmpty())
    }
}
