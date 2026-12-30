package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBattleConcentrationTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Concentrating hero", ClassBasis.FIGHTER, "Unexpected scene"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    @Test
    fun reactionDamagePausesMovementForConcentrationAndResumeDoesNotRollAgain() {
        faces.addAll(listOf(20, 1, 20))
        val actor = ActorRuntimeState.fresh(sheet).copy(concentration = "spell:bless")
        val start = battle.start(sheet, actor, 30)
        val reaction = battle.act(sheet, start.journal, BattleOrder.RETREAT)
        val hurt = battle.act(sheet, reaction.journal, BattleOrder.ACCEPT)
        assertFalse(hurt.reaction)
        assertEquals("p1", hurt.next)
        assertEquals(5, hurt.view["distance"])
        assertEquals(listOf("CONCENTRATION_SAVE"), hurt.view["legal"])
        assertEquals(actor.maxHp - 1, hurt.actor.currentHp)
        assertEquals(hurt, battle.resume(sheet, hurt.journal))
        faces.add(1)
        val moved = battle.act(sheet, hurt.journal, BattleOrder.CONCENTRATION_SAVE)
        assertEquals(10, moved.view["distance"])
        assertEquals(25.0, moved.actor.movementLeft)
        assertNull(moved.actor.concentration)
        assertEquals(actor.maxHp - 1, moved.actor.currentHp)
        assertEquals(4, thrown.size)
    }

    @Test
    fun directNpcDamageRequiresTheHeroConcentrationSaveBeforeNpcContinues() {
        faces.addAll(listOf(1, 20, 20, 20))
        val actor = ActorRuntimeState.fresh(sheet).copy(concentration = "spell:bless")
        val start = battle.start(sheet, actor, 30)
        val hurt = battle.act(sheet, start.journal, BattleOrder.STRIKE)
        assertEquals("p1", hurt.next)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, hurt.journal, BattleOrder.END_TURN) }
        val saved = battle.act(sheet, hurt.journal, BattleOrder.CONCENTRATION_SAVE)
        assertEquals("npc", saved.next)
        assertEquals("spell:bless", saved.actor.concentration)
        assertEquals(actor.maxHp - 1, saved.actor.currentHp)
    }

    @Test
    fun replayRejectsDifferentDieAndUnusedFacesBeforeAnyNewRoll() {
        faces.addAll(listOf(20, 1))
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 0)
        assertFalse(start.view["canMove"] as Boolean)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, start.journal, BattleOrder.RETREAT) }
        assertThrows(IllegalArgumentException::class.java) {
            battle.resume(sheet, start.journal.copy(initiative = listOf(ThrownFace(6, 3), ThrownFace(20, 1))))
        }
        assertThrows(IllegalArgumentException::class.java) {
            battle.resume(sheet, start.journal.copy(initiative = start.journal.initiative + ThrownFace(20, 1)))
        }
        assertTrue(start.journal.decisions.isEmpty())
        assertEquals(2, thrown.size)
    }

    @Test
    fun standingRoundsDownHalfSpeedAndPreservesCurrentHitPoints() {
        faces.addAll(listOf(20, 1))
        val actor = ActorRuntimeState.fresh(sheet).copy(currentHp = 3, conditions = setOf(Condition.PRONE))
        val start = battle.start(sheet, actor, 35)
        val upright = battle.act(sheet, start.journal, BattleOrder.STAND)
        assertEquals(18.0, upright.actor.movementLeft)
        assertEquals(3, upright.actor.currentHp)
        assertFalse(Condition.PRONE in upright.actor.conditions)
        assertEquals(2, thrown.size)
    }
}
