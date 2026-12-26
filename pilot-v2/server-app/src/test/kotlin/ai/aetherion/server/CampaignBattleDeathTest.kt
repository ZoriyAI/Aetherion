package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBattleDeathTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p4", "Another hero", ClassBasis.FIGHTER, "Another premise"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    private fun fallen(): BattleOutcome {
        faces.addAll(listOf(1, 20, 20))
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet).copy(currentHp = 1), 30)
        val hurt = battle.act(sheet, start.journal, BattleOrder.STRIKE)
        assertEquals(0, hurt.actor.currentHp)
        assertFalse(hurt.ended)
        return battle.act(sheet, hurt.journal, BattleOrder.END_TURN)
    }

    private fun nextSave(current: BattleOutcome): BattleOutcome {
        val npc = battle.act(sheet, current.journal, BattleOrder.END_TURN)
        return battle.act(sheet, npc.journal, BattleOrder.END_TURN)
    }

    @Test
    fun deathSavesAreMandatoryAndNaturalOneCountsTwiceThenThirdFailureEnds() {
        val due = fallen()
        assertEquals(listOf("DEATH_SAVE"), due.view["legal"])
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, due.journal, BattleOrder.END_TURN) }
        faces.add(1)
        val first = battle.act(sheet, due.journal, BattleOrder.DEATH_SAVE)
        assertEquals(2, first.actor.death.failures)
        val again = nextSave(first)
        faces.add(2)
        val dead = battle.act(sheet, again.journal, BattleOrder.DEATH_SAVE)
        assertTrue(dead.ended)
        assertTrue(dead.actor.death.dead)
        assertEquals("HERO_DEAD", dead.view["outcome"])
        assertFalse(Condition.UNCONSCIOUS in dead.actor.conditions)
    }

    @Test
    fun threeSuccessesStabilizeResetCountersAndNeverHeal() {
        var due = fallen()
        repeat(3) { index ->
            faces.add(10)
            val saved = battle.act(sheet, due.journal, BattleOrder.DEATH_SAVE)
            due = if (index == 2) saved else nextSave(saved)
        }
        assertTrue(due.ended)
        assertEquals("HERO_STABLE", due.view["outcome"])
        assertEquals(0, due.actor.currentHp)
        assertEquals(RuntimeDeath(0, 0, true, false), due.actor.death)
        assertEquals(due, battle.resume(sheet, due.journal))
    }

    @Test
    fun naturalTwentyRecoversOneHitPointAndStandingPaysHalfSpeed() {
        val due = fallen()
        faces.add(20)
        val alive = battle.act(sheet, due.journal, BattleOrder.DEATH_SAVE)
        assertEquals(1, alive.actor.currentHp)
        assertTrue(Condition.PRONE in alive.actor.conditions)
        assertFalse(Condition.UNCONSCIOUS in alive.actor.conditions)
        val upright = battle.act(sheet, alive.journal, BattleOrder.STAND)
        assertEquals(15.0, upright.actor.movementLeft)
        assertFalse(Condition.PRONE in upright.actor.conditions)
        assertEquals(1, upright.actor.currentHp)
    }

    @Test
    fun commonerDefeatAndHeroTruceCannotBeInvented() {
        val strong = characterInput(ClassBasis.FIGHTER).copy(armor = null, shield = false).build(
            TrialHero("p2", "Strong hero", ClassBasis.FIGHTER, "Third world"),
        )
        faces.addAll(listOf(20, 1, 20))
        val start = battle.start(strong, ActorRuntimeState.fresh(strong), 30)
        assertThrows(IllegalArgumentException::class.java) { battle.act(strong, start.journal, BattleOrder.TRUCE) }
        val won = battle.act(strong, start.journal, BattleOrder.STRIKE)
        assertTrue(won.ended)
        assertEquals("NPC_DOWN", won.view["outcome"])
        assertEquals(4, won.view["damage"])
        assertEquals(listOf(20, 20, 20), thrown)
    }

    @Test
    fun untrainedArmorDisadvantagesInitiativeAndStrengthUnarmedAttackWithoutRerollingResume() {
        val wizard = characterInput(
            ClassBasis.WIZARD,
        ).copy(dexterity = 10, strength = 10, armor = HeroArmor.CHAIN_MAIL, shield = false).build(
            TrialHero("p3", "Armored wizard", ClassBasis.WIZARD, "Fourth world"),
        )
        faces.addAll(listOf(20, 19, 1, 20, 1))
        val start = battle.start(wizard, ActorRuntimeState.fresh(wizard), 30)
        assertEquals(20.0, start.actor.movementLeft)
        val miss = battle.act(wizard, start.journal, BattleOrder.STRIKE)
        assertEquals(false, miss.view["hit"])
        assertEquals(0, miss.view["damage"])
        assertEquals(miss, battle.resume(wizard, miss.journal))
        assertEquals(5, thrown.size)
    }
}
