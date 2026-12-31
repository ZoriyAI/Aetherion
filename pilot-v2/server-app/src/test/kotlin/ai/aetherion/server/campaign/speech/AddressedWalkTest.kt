package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** Voting on a public move neither publishes a request early nor changes which hero made it. */
internal class AddressedWalkTest : LocalRoadFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ACCOUNT_REVIEW) """{"scope":"PLAY"}""" else super.gm.propose(role, context)
    }

    @Test
    fun finalVoterIsNotTheSpeaker() {
        assemble(4, starter = "p3")
        val request = "Герой 2, расскажи мне о пристани по дороге. Идём на рынок."
        say(request)
        vote()
        for (seat in listOf("p1", "p2", "p4")) {
            val view = reveal(seat)
            assertFalse("pendingAddress" in view || "addressedBy" in view)
            assertNull(saved().remarks)
            vote()
        }
        reveal("p3")
        assertEquals(request, saved().base.story.history.last().hero.words)
        assertNull(saved().pendingAddress)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals("p3", reveal("p2")["addressedBy"])
    }

    @Test
    fun cancelledVoteCannotBecomeAPublicRequest() {
        assemble(2)
        say("Герой 2, жди меня у пристани. Идём на рынок.")
        vote()
        reveal("p2")
        send(CampaignVerb.CANCEL)
        reveal("p1")
        assertNull(saved().pendingAddress)
        assertNull(saved().remarks)
    }
}
