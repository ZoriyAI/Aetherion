package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignDefensiveDuelTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Renamed hero", ClassBasis.FIGHTER, "Different world"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    private fun begin(vararg rolls: Int): BattleOutcome {
        faces.addAll(rolls.toList())
        return battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
    }

    @Test
    fun dodgeWorksOnAnOpportunityAttackAcrossAnInterruptedLegacyDuel() {
        val ready = battle.act(sheet, begin(20, 1).journal, BattleOrder.DODGE)
        assertEquals(listOf("p1"), ready.view["dodging"])
        val pause = battle.act(sheet, ready.journal, BattleOrder.RETREAT)
        assertTrue(pause.reaction)
        assertFalse("movementLeft" in pause.view)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, pause.journal, BattleOrder.DASH) }
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(pause.journal), BattleJournal::class.java)
        faces.addAll(listOf(20, 1))
        val step = battle.act(sheet, saved, BattleOrder.ACCEPT)
        assertEquals(false, step.view["hit"])
        assertEquals(listOf(20, 1), step.view["dice"])
        assertEquals(25.0, step.view["movementLeft"])
        assertEquals(step, battle.resume(sheet, step.journal))
        val npc = battle.act(sheet, step.journal, BattleOrder.END_TURN)
        val dodges = battle.act(sheet, npc.journal, BattleOrder.DODGE)
        assertEquals(listOf("p1", "npc"), dodges.view["dodging"])
        val next = battle.act(sheet, dodges.journal, BattleOrder.END_TURN)
        assertEquals(listOf("npc"), next.view["dodging"])
        assertEquals(listOf(20, 20, 20, 20), thrown)
    }

    @Test
    fun dashPaysForMovementAlreadyMadeAndCannotStackOrCancelTheReaction() {
        val pause = battle.act(sheet, begin(20, 1).journal, BattleOrder.RETREAT)
        val moved = battle.act(sheet, pause.journal, BattleOrder.DECLINE)
        val rush = battle.act(sheet, moved.journal, BattleOrder.DASH)
        assertEquals(55.0, rush.actor.movementLeft)
        assertEquals(0, rush.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(10, rush.view["distance"])
        assertEquals(rush, battle.resume(sheet, rush.journal))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, rush.journal, BattleOrder.DODGE) }
        val close = battle.act(sheet, rush.journal, BattleOrder.APPROACH)
        val again = battle.act(sheet, close.journal, BattleOrder.RETREAT)
        assertTrue(again.reaction)
        assertEquals(listOf(20, 20), thrown)
    }
}
