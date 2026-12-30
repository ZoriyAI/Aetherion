package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.withReadiedResource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSecondWindBattleTest : CampaignCureFixture() {
    @Test
    fun bonusActionHealsRecordsOneD10AndReplaysWithOrWithoutInitialCounter() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val fresh = ActorRuntimeState.fresh(sheet).withWindCounter(sheet).copy(currentHp = 1, concentration = "spell:bless")
        for (initial in listOf(fresh, fresh.copy(resources = fresh.resources.filterNot { it.pool == Pool.SECOND_WIND }))) {
            val start = begin(sheet, initial)
            assertTrue("SECOND_WIND" in start.legal())
            faces.add(5)
            val healed = battle.act(sheet, start.journal, BattleOrder.SECOND_WIND)
            assertEquals(7, healed.actor.currentHp)
            assertEquals(6, healed.view["healed"])
            assertEquals(listOf(5), healed.view["dice"])
            assertEquals(listOf(ThrownFace(10, 5)), healed.journal.decisions.single().rolls)
            assertEquals("spell:bless", healed.actor.concentration)
            assertEquals(1, healed.actor.left(Pool.ACTION))
            assertEquals(0, healed.actor.left(Pool.BONUS_ACTION))
            assertEquals(1, healed.actor.left(Pool.REACTION))
            assertEquals(1, healed.actor.left(Pool.SECOND_WIND))
            assertFalse("SECOND_WIND" in healed.legal())
            val saved = trialJson.readValue(trialJson.writeValueAsBytes(healed.journal), BattleJournal::class.java)
            val diceBefore = thrown.toList()
            assertEquals(healed, battle.resume(sheet, saved))
            assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, saved, BattleOrder.SECOND_WIND) }
            assertEquals(diceBefore, thrown)
        }
        assertEquals(listOf(20, 20, 10, 20, 20, 10), thrown)
    }

    @Test
    fun spentOrdinaryActionDoesNotBlockWindAndTurnsRestoreBonusButNeverWindUses() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val start = begin(sheet)
        val acted = battle.act(sheet, start.journal, BattleOrder.DISENGAGE)
        assertEquals(0, acted.actor.left(Pool.ACTION))
        assertTrue("SECOND_WIND" in acted.legal())
        faces.add(1)
        val first = battle.act(sheet, acted.journal, BattleOrder.SECOND_WIND)
        assertEquals(0, first.view["healed"])
        assertEquals(0, first.actor.left(Pool.ACTION))
        val npc = battle.act(sheet, first.journal, BattleOrder.END_TURN)
        assertFalse("SECOND_WIND" in npc.legal())
        val again = battle.act(sheet, npc.journal, BattleOrder.END_TURN)
        assertTrue("SECOND_WIND" in again.legal())
        assertEquals(1, again.actor.left(Pool.SECOND_WIND))
        faces.add(10)
        val second = battle.act(sheet, again.journal, BattleOrder.SECOND_WIND)
        assertEquals(0, second.actor.left(Pool.SECOND_WIND))
        val next = battle.act(sheet, battle.act(sheet, second.journal, BattleOrder.END_TURN).journal, BattleOrder.END_TURN)
        assertEquals(1, next.actor.left(Pool.BONUS_ACTION))
        assertEquals(0, next.actor.left(Pool.SECOND_WIND))
        assertFalse("SECOND_WIND" in next.legal())
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, next.journal, BattleOrder.SECOND_WIND) }
    }

    @Test
    fun pendingWindowsIncapacitationAndWrongOwnerExcludeWindBeforeDice() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val start = begin(sheet)
        val profile = CampaignBattleProfile(catalog)
        val view = CampaignBattleView(sheet, profile, 30)
        val hero = start.frame.state.fighters.getValue(sheet.hero)
        val trigger = Trigger(ActorId("npc"), sheet.hero, TurnId("pending"))
        val reaction = engine.apply(start.frame.state, trigger, Effect.OpenReactionWindow(Effect.Heal(1)))
        val unable = hero.tweaked(conditions = setOf(Condition.INCAPACITATED))
        val spent = hero.withReadiedResource(Resource(Pool.BONUS_ACTION), Counter(0, 1))
        val candidates = listOf(
            start.frame.copy(state = reaction),
            start.frame.copy(state = start.frame.state.copy(awaitingConcentration = trigger)),
            start.frame.copy(deathSaveDue = true),
            start.frame.copy(truce = true),
            start.frame.copy(order = start.frame.order.advance()),
            start.frame.copy(state = start.frame.state.copy(fighters = start.frame.state.fighters + (sheet.hero to unable))),
            start.frame.copy(state = start.frame.state.copy(fighters = start.frame.state.fighters + (sheet.hero to spent))),
        )
        candidates.forEach { assertFalse("SECOND_WIND" in view.legal(it)) }
        assertEquals(listOf(20, 20), thrown)
    }

    private fun BattleOutcome.legal() = view["legal"] as List<*>
    private fun ActorRuntimeState.left(pool: Pool) = resources.single { it.pool == pool }.left
}
