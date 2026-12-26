package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCureBattleTest : CampaignCureFixture() {
    @Test
    fun explicitSelfCastPaysOneActionOneSlotAndReplaysExactlyWithoutNewDice() {
        val sheet = cureSheet()
        val actor = ActorRuntimeState.fresh(sheet).copy(currentHp = 1, concentration = "spell:bless")
        val start = begin(sheet, actor)
        assertTrue(start.canCure())
        assertFalse("healed" in start.view)
        assertEquals(1, start.actor.currentHp)
        faces.addAll(listOf(1, 1))
        val healed = battle.act(sheet, start.journal, BattleOrder.CURE_SELF)
        assertEquals(6, healed.actor.currentHp)
        assertEquals(5, healed.view["healed"])
        assertEquals("spell:bless", healed.actor.concentration)
        assertEquals(1, healed.actor.slots.single().used)
        assertEquals(0, healed.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(1, healed.actor.resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertEquals(listOf(ThrownFace(8, 1), ThrownFace(8, 1)), healed.journal.decisions.single().rolls)
        assertFalse(healed.canCure())
        assertEquals(listOf(20, 20, 8, 8), thrown)
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(healed.journal), BattleJournal::class.java)
        assertEquals(healed, battle.resume(sheet, saved))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, saved, BattleOrder.CURE_SELF) }
        assertEquals(listOf(20, 20, 8, 8), thrown)
        val npc = battle.act(sheet, saved, BattleOrder.END_TURN)
        assertFalse(npc.canCure())
        assertFalse("healed" in npc.view)
        val ready = battle.act(sheet, npc.journal, BattleOrder.END_TURN)
        assertTrue(ready.canCure())
        faces.addAll(listOf(1, 1))
        val second = battle.act(sheet, ready.journal, BattleOrder.CURE_SELF)
        assertEquals(2, second.actor.slots.single().used)
        val next = battle.act(sheet, battle.act(sheet, second.journal, BattleOrder.END_TURN).journal, BattleOrder.END_TURN)
        assertFalse(next.canCure())
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, next.journal, BattleOrder.CURE_SELF) }
    }

    @Test
    fun wisdomCasterUsesWisdomAndReportsOnlyActualRecoveryAtMaximum() {
        val sheet = cureSheet(ClassBasis.CLERIC)
        val actor = ActorRuntimeState.fresh(sheet).copy(currentHp = sheet.maximumHp.value - 1)
        val start = begin(sheet, actor)
        faces.addAll(listOf(8, 8))
        val healed = battle.act(sheet, start.journal, BattleOrder.CURE_SELF)
        assertEquals(sheet.maximumHp.value, healed.actor.currentHp)
        assertEquals(1, healed.view["healed"])
        assertEquals(1, healed.actor.slots.single().used)
    }

    @Test
    fun wisdomAndCharismaRemainDifferentAndHeldWeaponLeavesOneFreeHand() {
        val weapon = HeldWeapon("p1", "item:" + "c".repeat(32), "weapon:club", "STR")
        val sheet = cureSheet(ClassBasis.DRUID, held = weapon)
        val start = begin(sheet, ActorRuntimeState.fresh(sheet).copy(currentHp = 1))
        assertTrue(start.canCure())
        faces.addAll(listOf(1, 1))
        val healed = battle.act(sheet, start.journal, BattleOrder.CURE_SELF)
        assertEquals(6, healed.view["healed"])
        assertEquals(7, healed.actor.currentHp)
        assertEquals(weapon.id, healed.view["weapon"])
    }
}
