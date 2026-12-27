package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceCampaignTest : PartyTacticsFixture() {
    private var reception = "HESITANT"
    private var calls = 0
    private val request = "Прошу больше не брать плату за проход."
    private val peace = "Предлагаю прекратить бой."
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.TACTIC && trialJson.readTree(context).has("influence")) {
            calls++
            trialJson.writeValueAsString(
                mapOf(
                    "attitude" to "HOSTILE",
                    "reception" to reception,
                    "skill" to "PERSUASION",
                    "repeat" to "NEW",
                    "onAgreement" to "Договорились.",
                    "onRefusal" to "И речи быть не может.",
                ),
            )
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun turn(order: String = "PARLEY") {
        start()
        npc("END_TURN")
        reveal("p1")
        action = "$order:resident:opening"
    }

    @Test
    fun tollIsNotCeasefireAndRelaunchDoesNotReroll() {
        turn()
        val before = saved().party
        val proposal = say(request)
        assertNull(proposal["battle"])
        assertEquals(false, (proposal["parley"] as Map<*, *>)["ceasefire"])
        assertEquals(before, saved().party)
        assertTrue(send(CampaignVerb.CONTINUE).containsKey("parley"))
        assertEquals(0, calls)
        faces.addAll(listOf(19, 20))
        val pay = cmd(CampaignVerb.CONFIRM)
        val result = send(CampaignVerb.CONFIRM)
        val view = result["battle"] as Map<*, *>
        assertEquals(false, view["ended"])
        assertEquals(false, view["canAct"])
        assertEquals(listOf(19, 20), view["dice"])
        assertTrue(result["answer"].toString().contains("Договорились."))
        assertFalse(saved().toString().contains("И речи быть не может."))
        assertEquals(result, run(pay))
        assertEquals(1, calls)
    }

    @Test
    fun cancellationAndInvalidModelKeepTheAction() {
        turn()
        val before = saved().party
        say(request)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, mapOf("success" to true)) }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN")) }
        send(CampaignVerb.CANCEL)
        assertEquals(before, saved().party)
        say(request)
        reception = "GUESS"
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CONFIRM) }
        assertNotLost()
        reception = "UNCLEAR"
        assertFalse(send(CampaignVerb.CONFIRM).containsKey("parley"))
        assertEquals(before, saved().party)
    }

    private fun assertNotLost() {
        assertTrue(run().containsKey("parley"))
    }

    @Test
    fun eachAllyMustAgreeAndDecliningReturnsToTheOriginalInitiative() {
        turn("PEACE")
        reception = "WILLING"
        say(peace)
        send(CampaignVerb.CONFIRM)
        val vote = reveal("p2")
        assertEquals("TRUCE_VOTE", (vote["parley"] as Map<*, *>)["kind"])
        send(CampaignVerb.CANCEL)
        val battle = reveal("p1")["battle"] as Map<*, *>
        assertEquals("p1", battle["next"])
        assertEquals(false, battle["canAct"])
        assertEquals(false, battle["ended"])
        assertEquals(1, calls)
        saved()
    }

    @Test
    fun peaceAfterAllConsentsDoesNotActForAnotherPlayer() {
        turn("PEACE")
        reception = "WILLING"
        say(peace)
        send(CampaignVerb.CONFIRM)
        reveal("p2")
        assertNotLost()
        send(CampaignVerb.CONFIRM)
        val view = reveal("p1")
        assertEquals("TRUCE", (view["battle"] as Map<*, *>)["outcome"])
        assertTrue(saved().base.story.history.last().gm.reply.contains("Договорились."))
        assertEquals(1, calls)
    }
}
