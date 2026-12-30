package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.HeroArmor
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignCureGuardTest : CampaignCureFixture() {
    @Test
    fun preparationIsNeverAutomaticAndAUsedActionCannotBeSpentAgain() {
        val ordinary = cureSheet(prepared = false)
        val start = begin(ordinary)
        assertFalse(start.canCure())
        assertThrows(IllegalArgumentException::class.java) { battle.act(ordinary, start.journal, BattleOrder.CURE_SELF) }
        val prepared = cureSheet()
        val before = begin(prepared)
        val spent = battle.act(prepared, before.journal, BattleOrder.DISENGAGE)
        assertFalse(spent.canCure())
        assertThrows(IllegalArgumentException::class.java) { battle.act(prepared, spent.journal, BattleOrder.CURE_SELF) }
        assertEquals(listOf(20, 20, 20, 20), thrown)
    }

    @Test
    fun untrainedArmorFullHandsAndIncapacitatingConditionsPreventCastingBeforeDice() {
        val club = HeldWeapon("p1", "item:" + "b".repeat(32), "weapon:club", "STR")
        val sheets = listOf(
            cureSheet(armor = HeroArmor.PLATE),
            cureSheet(ClassBasis.CLERIC, shield = true, held = club),
            cureSheet(ClassBasis.PALADIN, held = club.copy(id = "weapon:greatsword")),
        )
        for (sheet in sheets) {
            faces.addAll(listOf(20, 19, 1))
            val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
            faces.clear()
            assertFalse(start.canCure())
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, start.journal, BattleOrder.CURE_SELF) }
        }
        for (condition in listOf(Condition.INCAPACITATED, Condition.STUNNED, Condition.PARALYZED, Condition.PETRIFIED)) {
            val sheet = cureSheet()
            val actor = ActorRuntimeState.fresh(sheet).copy(conditions = setOf(condition))
            faces.addAll(listOf(20, 19, 1))
            val start = battle.start(sheet, actor, 30)
            faces.clear()
            assertFalse(start.canCure())
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, start.journal, BattleOrder.CURE_SELF) }
        }
        assertFalse(thrown.any { it == 8 })
    }

    @Test
    fun pendingReactionAndOtherActorsTurnNeverAllowSelfCasting() {
        val sheet = cureSheet()
        val start = begin(sheet)
        val pending = battle.act(sheet, start.journal, BattleOrder.RETREAT)
        assertFalse(pending.canCure())
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, pending.journal, BattleOrder.CURE_SELF) }
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        assertFalse(npc.canCure())
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, npc.journal, BattleOrder.CURE_SELF) }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun changingOrAddingHealingReplayFacesIsRejectedWithoutLiveDice() {
        val sheet = cureSheet()
        val start = begin(sheet, ActorRuntimeState.fresh(sheet).copy(currentHp = 1))
        faces.addAll(listOf(1, 2))
        val healed = battle.act(sheet, start.journal, BattleOrder.CURE_SELF)
        val decision = healed.journal.decisions.single()
        val changed = decision.copy(rolls = listOf(ThrownFace(6, 1), ThrownFace(8, 2)))
        val extra = decision.copy(rolls = decision.rolls + ThrownFace(8, 2))
        for (wrong in listOf(changed, extra)) {
            assertThrows(IllegalArgumentException::class.java) { battle.resume(sheet, healed.journal.copy(decisions = listOf(wrong))) }
        }
        assertEquals(listOf(20, 20, 8, 8), thrown)
    }
}
