package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyTacticsCandidatesTest : PartyTacticsFixture() {
    @Test
    fun spentActionReturnIsRemovedOnlyFromTheModelsChoicesAndInvalidProposalDoesNothing() {
        start()
        faces.add(19)
        npc("STRIKE:p2")
        npc("RETREAT:p1")
        reveal("p1")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        reveal("p2")
        send(CampaignVerb.REACT, mapOf("accept" to false))
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { npc("APPROACH:p1") }
        assertEquals(before, saved())
        val request = requests.last()
        assertFalse(request["battle"]["legal"].map { it.asText() }.contains("APPROACH:p1"))
        assertTrue(request["battle"]["legal"].map { it.asText() }.contains("RETREAT:p1"))
        withParty { _, _, current -> assertTrue("APPROACH:p1" in current.legal) }
        npc("END_TURN")
        assertEquals("END_TURN", requireNotNull(saved().party).decisions.last().key)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun unusedActionAllowsOneReturnButNotRepeatedUnchangedBoardOscillation() {
        start()
        withParty { engine, game, initial ->
            var result = departed(engine, game, initial)
            assertTrue("APPROACH:p1" in PartyTactics.candidates(result))
            result = engine.group.act(game, result, "APPROACH:p1")
            assertTrue("RETREAT:p1" in result.legal)
            assertFalse("RETREAT:p1" in PartyTactics.candidates(result))
            val first = partyMovementDestination(result.frame, BattleOrder.RETREAT, ActorId("p1"))
            val diagonal = partyMovementDestination(result.frame, BattleOrder.RETREAT, ActorId("p2"))
            assertNotEquals(first, diagonal)
            assertTrue("RETREAT:p2" in PartyTactics.candidates(result))
            result = departed(engine, game, result)
            assertTrue("APPROACH:p1" in result.legal)
            assertFalse("APPROACH:p1" in PartyTactics.candidates(result))
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun attemptedReactionChangesSituationEvenOnMissAndRestoresTheReturnCandidate() {
        start()
        withParty { engine, game, initial ->
            faces.add(19)
            val spent = engine.group.act(game, initial, "STRIKE:p2")
            val waiting = engine.group.act(game, spent, "RETREAT:p1")
            faces.add(1)
            val missed = engine.group.act(game, waiting, "ACCEPT")
            val departed = engine.group.act(game, missed, "DECLINE")
            assertEquals(0, missed.frame.damage)
            assertTrue("APPROACH:p1" in PartyTactics.candidates(departed))
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun actionAtTheAwayPositionPermitsReturnDespiteSpendingItsAction() {
        start()
        withParty { engine, game, initial ->
            val away = departed(engine, game, initial)
            val disengaged = engine.group.act(game, away, "DISENGAGE")
            assertTrue("APPROACH:p1" in PartyTactics.candidates(disengaged))
            val returned = engine.group.act(game, disengaged, "APPROACH:p1")
            assertFalse("RETREAT:p1" in PartyTactics.candidates(returned))
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun damageFromAReactionRestoresTheReturnDespiteAnAlreadySpentAction() {
        start()
        withParty { engine, game, initial ->
            faces.add(19)
            val spent = engine.group.act(game, initial, "STRIKE:p2")
            val waiting = engine.group.act(game, spent, "RETREAT:p1")
            faces.add(19)
            val hurt = engine.group.act(game, waiting, "ACCEPT")
            val departed = engine.group.act(game, hurt, "DECLINE")
            assertEquals(1, hurt.frame.damage)
            assertTrue("APPROACH:p1" in PartyTactics.candidates(departed))
            val returned = engine.group.act(game, departed, "APPROACH:p1")
            assertEquals(
                initial.frame.state.fighters.getValue(initial.frame.order.current).point,
                returned.frame.state.fighters.getValue(returned.frame.order.current).point,
            )
        }
        assertTrue(faces.isEmpty())
    }

    private fun departed(engine: CampaignBattle, game: CampaignSessionV2, initial: PartyResult): PartyResult {
        val first = engine.group.act(game, initial, "RETREAT:p1")
        val second = engine.group.act(game, first, "DECLINE")
        return engine.group.act(game, second, "DECLINE")
    }
}
