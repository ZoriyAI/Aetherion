package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRebukeFlowPactTest : CampaignRebukeFlowFixture() {
    private fun spentSecondLevel(): Pair<CharacterSheet, BattleOutcome> {
        val sheet = warlock(gain = LevelGain(null, LevelGain.fixedGain(warlock())))
        val initial = duel(sheet)
        assertEquals(RuntimeSlot(1, 0, 2, 2), initial.actor.slots.single())
        val first = answerHit(sheet, initial)
        assertEquals(RuntimeSlot(1, 1, 2, 2), first.actor.slots.single())
        val hero = battle.act(sheet, first.journal, BattleOrder.END_TURN)
        val nextRound = battle.act(sheet, hero.journal, BattleOrder.END_TURN)
        assertEquals(first.frame.order.round + 1, nextRound.frame.order.round)
        val second = answerHit(sheet, nextRound)
        assertEquals(RuntimeSlot(1, 2, 2, 2), second.actor.slots.single())
        return sheet to second
    }

    private fun answerHit(sheet: CharacterSheet, before: BattleOutcome): BattleOutcome {
        assertEquals(npc, before.frame.next)
        faces.add(19)
        val waiting = battle.act(sheet, before.journal, BattleOrder.STRIKE)
        assertOffer(waiting.frame, npc)
        faces.addAll(listOf(20, 1, 1))
        return battle.act(sheet, waiting.journal, BattleOrder.HELLISH_REBUKE)
    }

    private fun castAfterRest(sheet: CharacterSheet, actor: ActorRuntimeState) {
        faces.addAll(listOf(20, 1))
        val initial = battle.start(sheet, actor, 30)
        val ready = if (Condition.PRONE in actor.conditions) battle.act(sheet, initial.journal, BattleOrder.STAND) else initial
        val npcTurn = battle.act(sheet, ready.journal, BattleOrder.END_TURN)
        val cast = answerHit(sheet, npcTurn)
        assertEquals(RuntimeSlot(1, 1, 2, 2), cast.actor.slots.single())
        assertEquals(cast, replay.resume(sheet, roundTrip(cast.journal, BattleJournal::class.java)))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun secondLevelSpendsTwoPactSlotsInSeparateRoundsAndReplaysBothWithoutLiveDice() {
        val (sheet, second) = spentSecondLevel()
        assertEquals(2, sheet.level.value)
        assertEquals(2, second.journal.decisions.count { it.order == BattleOrder.HELLISH_REBUKE })
        assertEquals(0, second.frame.left(sheet.hero, Pool.REACTION))
        assertEquals(1, second.frame.left(sheet.hero, Pool.ACTION))
        assertEquals(1, second.frame.left(sheet.hero, Pool.BONUS_ACTION))
        assertEquals(0, second.frame.left(npc, Pool.ACTION))
        assertEquals(2, second.resident.hp)
        assertEquals(RebukeResult(npc, 13, true, false, 1), second.frame.rebukeResult)
        assertEquals(second, replay.resume(sheet, roundTrip(second.journal, BattleJournal::class.java)))
        assertEquals(listOf(20, 20, 20, 20, 10, 10, 20, 20, 10, 10), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun completedShortRestRecoversBothActuallySpentPactSlotsWithoutHealingOrSpendingHitDice() {
        val (sheet, spent) = spentSecondLevel()
        val rolls = thrown.toList()
        val rested = CampaignRest.begin(sheet, spent.actor, 100, RestKind.SHORT)
        assertEquals(160L, rested.minute)
        assertEquals(RuntimeSlot(1, 0, 2, 2), rested.actor.slots.single())
        assertEquals(spent.actor.currentHp, rested.actor.currentHp)
        assertEquals(spent.actor.availableHitDice, rested.actor.availableHitDice)
        assertEquals(0, rested.healed)
        assertNull(rested.face)
        assertEquals(rolls, thrown)
        assertEquals(spent, replay.resume(sheet, roundTrip(spent.journal, BattleJournal::class.java)))
        castAfterRest(sheet, roundTrip(rested.actor, ActorRuntimeState::class.java))
    }

    @Test
    fun completedLongRestRecoversBothActuallySpentPactSlotsAndHpBeforeAnotherReaction() {
        val (sheet, spent) = spentSecondLevel()
        val rolls = thrown.toList()
        val rested = CampaignRest.begin(sheet, spent.actor, 100, RestKind.LONG)
        assertTrue(Condition.PRONE in rested.actor.conditions)
        assertEquals(580L, rested.minute)
        assertEquals(580L, rested.actor.lastLongRest)
        assertEquals(RuntimeSlot(1, 0, 2, 2), rested.actor.slots.single())
        assertEquals(sheet.maximumHp.value, rested.actor.currentHp)
        assertEquals(2, rested.healed)
        assertEquals(listOf(8, 8), rested.actor.availableHitDice)
        assertEquals(rolls, thrown)
        assertEquals(spent, replay.resume(sheet, roundTrip(spent.journal, BattleJournal::class.java)))
        castAfterRest(sheet, roundTrip(rested.actor, ActorRuntimeState::class.java))
    }
}
