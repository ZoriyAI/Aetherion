package ai.aetherion.server

import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.applyTimedMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignStandingParityTest : PartyBattleActionsFixture() {
    @Test
    fun duelAndGroupUseTheSameRoundedCostWithOddSpeedAndMastery() {
        val start = frame().beginTurn(0, 35.0).withUnit(caster.hero) { it.tweaked(conditions = setOf(Condition.PRONE)) }
        for (before in listOf(start, start.copy(state = start.state.applyTimedMastery(firstResident, caster.hero, WeaponMastery.SLOW)))) {
            val duel = CampaignBattleReducer(caster, profile, 35, engine, DicePort { error("Standing must not roll") })
                .apply(before, BattleOrder.STAND)
            val group = actions(speed = 35).apply(before, "STAND")
            assertEquals(duel.state, group.state)
            assertEquals(if (before === start) 18.0 else 13.0, group.state.fighters.getValue(caster.hero).movementLeft)
            assertEquals(before.state.fighters.getValue(caster.hero).resources, group.state.fighters.getValue(caster.hero).resources)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun bothAdaptersRejectInsufficientMovementBeforeRemovingProne() {
        val start = frame().beginTurn(0, 35.0).withUnit(caster.hero) {
            it.tweaked(conditions = setOf(Condition.PRONE), movementLeft = 16.0)
        }
        assertFalse("STAND" in actions(speed = 35).legal(start))
        assertThrows(IllegalArgumentException::class.java) { actions(speed = 35).apply(start, "STAND") }
        assertThrows(IllegalArgumentException::class.java) {
            CampaignBattleReducer(caster, profile, 35, engine, DicePort { error("Standing must not roll") }).apply(start, BattleOrder.STAND)
        }
        assertTrue(Condition.PRONE in start.state.fighters.getValue(caster.hero).conditions)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun currentPolicyIncludesExhaustionAndCannotStandAtZeroSpeed() {
        val before = frame().beginTurn(0, 35.0).withUnit(caster.hero) { it.tweaked(conditions = setOf(Condition.PRONE)) }
        val slowed = before.copy(state = before.state.applyTimedMastery(firstResident, caster.hero, WeaponMastery.SLOW))
        val tired = slowed.copy(
            state = engine.apply(
                slowed.state,
                ai.aetherion.rules.Trigger(caster.hero, caster.hero, turn),
                ai.aetherion.rules.Effect.ApplyCondition(Condition.EXHAUSTION),
            ),
        )
        assertEquals(10.0, tired.standingCost(35.0))
        assertEquals(10.0, actions(speed = 35).apply(tired, "STAND").state.fighters.getValue(caster.hero).movementLeft)
        assertFalse(before.canStand(0.0))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun standingDoesNotAddFieldsOrChangeUnrelatedDecisionSerialization() {
        val old = BattleDecision(BattleOrder.STAND, emptyList())
        val oldJson = trialJson.writeValueAsString(old)
        assertFalse(oldJson.contains("standing"))
        assertEquals(oldJson, trialJson.writeValueAsString(trialJson.readValue(oldJson, BattleDecision::class.java)))
        val party = PartyDecision("p1", "STAND", emptyList())
        val partyJson = trialJson.writeValueAsString(party)
        assertFalse(partyJson.contains("standing"))
        assertEquals(partyJson, trialJson.writeValueAsString(trialJson.readValue(partyJson, PartyDecision::class.java)))
    }

    @Test
    fun duelJournalResumeRetainsRoundedOddSpeedAndNeverRepeatsARoll() {
        val battle = CampaignBattle(
            catalog,
            DicePort { die ->
                thrown.add(die.value)
                faces.removeFirst()
            },
        )
        faces.addAll(listOf(20, 1))
        val initial = ActorRuntimeState.fresh(caster).copy(conditions = setOf(Condition.PRONE))
        val start = battle.start(caster, initial, 35)
        val upright = battle.act(caster, start.journal, BattleOrder.STAND)
        assertEquals(18.0, upright.actor.movementLeft)
        val encoded = trialJson.writeValueAsString(upright.journal)
        val decoded = trialJson.readValue(encoded, BattleJournal::class.java)
        assertEquals(upright, battle.resume(caster, decoded))
        assertEquals(encoded, trialJson.writeValueAsString(decoded))
        assertFalse(encoded.contains("standing"))
        assertEquals(listOf(20, 20), thrown)
    }
}
