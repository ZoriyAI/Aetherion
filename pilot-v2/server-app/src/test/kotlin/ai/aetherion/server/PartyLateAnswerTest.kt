package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyLateAnswerTest : PartyTacticsFixture() {
    private var duringProposal: (() -> Unit)? = null
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.TACTIC) {
            val pending = duringProposal
            duringProposal = null
            pending?.invoke()
        }
        super.gm.propose(role, context)
    }

    @Test
    fun lateStrikeCannotRollWhenAnotherOperationHasAlreadyTransferredThePhone() {
        start()
        val stale = cmd(CampaignVerb.NPC_STEP).copy(operation = "a".repeat(32))
        duringProposal = {
            npc("END_TURN")
            action = "STRIKE:p1"
        }
        assertThrows(StorageFailure.Conflict::class.java) { run(stale) }
        assertEquals(CampaignPhase.HANDOFF, run()["phase"])
        assertEquals("END_TURN", requireNotNull(saved().party).decisions.single().key)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun doubleSubmissionMayPrepareTwiceButOnlyOneStrikeCanRoll() {
        start()
        val same = cmd(CampaignVerb.NPC_STEP)
        faces.add(19)
        duringProposal = { npc("STRIKE:p1") }
        val view = run(same)
        assertEquals(view, run(same))
        assertEquals(2, requests.size)
        assertEquals(1, requireNotNull(saved().party).decisions.size)
        assertTrue(faces.isEmpty())
    }
}
