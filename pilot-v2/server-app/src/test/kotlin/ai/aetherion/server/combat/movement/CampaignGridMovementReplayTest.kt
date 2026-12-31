package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The duel journal records directional intent, preserving paid steps and interrupted crossings on replay. */
internal class CampaignGridMovementReplayTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Grid traveller", ClassBasis.FIGHTER, "Unfamiliar ground"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    private fun begin(): BattleOutcome {
        faces.addAll(listOf(20, 1))
        return battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
    }

    private fun reload(outcome: BattleOutcome): BattleOutcome = battle.resume(
        sheet,
        trialJson.readValue(trialJson.writeValueAsBytes(outcome.journal), BattleJournal::class.java),
    )

    @Test
    fun sidestepSpendsMovementOnlyAndSurvivesJournalReplayWithoutNewDice() {
        val start = begin()
        val step = battle.act(sheet, start.journal, BattleOrder.STEP_N)
        assertFalse(step.reaction)
        assertEquals(25.0, step.actor.movementLeft)
        assertEquals(start.actor.point.x, step.actor.point.x)
        assertEquals(5.0, kotlin.math.abs(start.actor.point.y - step.actor.point.y))
        assertEquals(start.actor.resources, step.actor.resources)
        assertEquals(BattleOrder.STEP_N, step.journal.decisions.single().order)
        assertEquals(step, reload(step))
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun diagonalCrossingPausesBeforePaymentAndReplayedDeclineSpendsExactlyOneStep() {
        val start = begin()
        val waiting = battle.act(sheet, start.journal, BattleOrder.STEP_NW)
        assertTrue(waiting.reaction)
        assertEquals("npc", waiting.next)
        assertEquals(start.actor.point, waiting.actor.point)
        assertEquals(30.0, waiting.actor.movementLeft)
        assertEquals(waiting, reload(waiting))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, waiting.journal, BattleOrder.STEP_N) }
        val moved = battle.act(sheet, waiting.journal, BattleOrder.DECLINE)
        assertFalse(moved.reaction)
        assertEquals(25.0, moved.actor.movementLeft)
        assertEquals(start.actor.point.x - 5.0, moved.actor.point.x)
        assertEquals(5.0, kotlin.math.abs(start.actor.point.y - moved.actor.point.y))
        assertEquals(1, moved.frame.state.fighters.getValue(battle.profile.npc).resources.getValue(reaction).left)
        assertEquals(moved, reload(moved))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, moved.journal, BattleOrder.DECLINE) }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun acceptedGridReactionReplaysStoredFaceAndPaysOnlyTheReactorsReaction() {
        val start = begin()
        val waiting = battle.act(sheet, start.journal, BattleOrder.STEP_W)
        faces.add(17)
        val moved = battle.act(sheet, waiting.journal, BattleOrder.ACCEPT)
        assertEquals(1, moved.view["damage"])
        assertEquals(start.actor.currentHp - 1, moved.actor.currentHp)
        assertEquals(25.0, moved.actor.movementLeft)
        assertEquals(0, moved.frame.state.fighters.getValue(battle.profile.npc).resources.getValue(reaction).left)
        assertEquals(1, moved.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(moved, reload(moved))
        assertEquals(listOf(20, 20, 20), thrown)
    }

    @Test
    fun occupiedAndNpcDirectionalCommandsAreRejectedBeforeDiceOrResources() {
        val start = begin()
        assertFalse("STEP_E" in (start.view["legal"] as List<*>))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, start.journal, BattleOrder.STEP_E) }
        val forged = start.journal.append(BattleDecision(BattleOrder.STEP_E, emptyList()))
        assertThrows(IllegalArgumentException::class.java) { battle.resume(sheet, forged) }
        assertEquals(start, reload(start))
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        assertTrue((npc.view["legal"] as List<*>).filterIsInstance<String>().none { it in gridOrderKeys })
        assertFalse("stepOptions" in npc.view)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, npc.journal, BattleOrder.STEP_W) }
        assertEquals(npc, reload(npc))
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun disengageSuppressesGridReactionAndExhaustedMovementCannotBeForged() {
        val start = begin()
        val safe = battle.act(sheet, start.journal, BattleOrder.DISENGAGE)
        var moved = safe
        repeat(6) { moved = battle.act(sheet, moved.journal, BattleOrder.STEP_W) }
        assertFalse(moved.reaction)
        assertEquals(0.0, moved.actor.movementLeft)
        assertEquals(0, moved.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertTrue((moved.view["legal"] as List<*>).filterIsInstance<String>().none { it in gridOrderKeys })
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, moved.journal, BattleOrder.STEP_W) }
        assertEquals(moved, reload(moved))
        assertEquals(listOf(20, 20), thrown)
    }
}
