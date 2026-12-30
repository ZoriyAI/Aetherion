package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ConditionInstancesReviewTest : CombatFixture() {
    private val poison = Effect.ApplyCondition(Condition.POISONED)
    private val fatigue = Effect.ApplyCondition(Condition.EXHAUSTION)
    private val focus = Effect.StartConcentration(SpellId("test-focus"))
    private val save = Effect.SavingThrow(0, DifficultyClass(10))
    private val check = Effect.AbilityCheck(0, DifficultyClass(10))
    private val reverse = Trigger(target, source, turn)

    @Test
    fun sameSourceCanHaveDifferentExpirationsWithoutStackingPenalties() {
        val once = initial().step(poison)
        val first = once.victim.instancesOf(Condition.POISONED).single()
        val twice = once.step(poison)
        assertEquals(2, twice.victim.instancesOf(Condition.POISONED).size)
        val expire = Effect.RemoveCondition(Condition.POISONED, first)
        val oneLeft = twice.step(expire)
        assertThrows(IllegalArgumentException::class.java) { oneLeft.step(expire) }
        faces.addAll(listOf(16, 7, 16, 7, 16, 16))
        assertEquals(7, twice.step(check, self).test!!.total)
        assertEquals(7, oneLeft.step(check, self).test!!.total)
        assertEquals(16, twice.step(save).test!!.total)
        val clear = oneLeft.step(Effect.RemoveCondition(Condition.POISONED))
        assertEquals(16, clear.step(check, self).test!!.total)
        assertEquals(6, thrown.size)
    }

    @Test
    fun sameFactsInAnotherWorldKeepTheCorrectWitnessAndNoDoubleRemoval() {
        val caster = ActorId("tide")
        val other = ActorId("wind")
        val victim = ActorId("sail")
        val start = CombatState(listOf(other, victim, caster).associateWith { fighter(it) })
        val a = Trigger(caster, victim, turn)
        val b = Trigger(other, victim, turn)
        val both = start.step(poison, a).step(poison, b)
        val sources = both.fighters.getValue(victim).instancesOf(Condition.POISONED)
        val end = Effect.RemoveCondition(Condition.POISONED, sources.single { it.source == other })
        val last = both.step(end, b).fighters.getValue(victim)
        assertEquals(caster, last.instancesOf(Condition.POISONED).single().source)
        assertTrue(Condition.POISONED in last.conditions)
        assertTrue(start.fighters.getValue(victim).conditions.isEmpty())
    }

    @Test
    fun hideEndingCannotRemoveASecondSourceOfInvisibility() {
        val invisible = Effect.ApplyCondition(Condition.INVISIBLE)
        val spell = initial().step(invisible)
        val both = spell.step(invisible, self)
        val hidden = both.victim.instancesOf(Condition.INVISIBLE).single { it.source == target }
        val exposed = both.step(Effect.RemoveCondition(Condition.INVISIBLE, hidden), self)
        assertEquals(spell.victim, exposed.victim)
    }

    @Test
    fun exhaustionOnlyAffectsTheRollerAcrossChecksSavesAndAttacks() {
        val tired = initial().step(fatigue).step(fatigue)
        faces.addAll(listOf(13, 13, 13, 13, 20, 13))
        assertEquals(13, tired.step(check).test!!.total)
        assertEquals(9, tired.step(check, self).test!!.total)
        assertEquals(9, tired.step(save).test!!.total)
        assertFalse(tired.step(shot, reverse).test!!.success)
        assertTrue(tired.step(shot, reverse).test!!.critical)
        val fallen = tired.step(damage(30))
        val deathSave = fallen.step(Effect.DeathSave(0), self)
        assertEquals(9, deathSave.test!!.total)
        assertEquals(1, deathSave.victim.death.failures)
    }

    @Test
    fun sixthLevelKillsAndEndsConcentrationWithoutADeathSave() {
        val tired = (1..5).fold(initial().step(focus)) { state, _ -> state.step(fatigue) }
        assertEquals(5.0, tired.victim.movementLeft)
        val dead = tired.step(fatigue)
        assertEquals(6, dead.victim.exhaustionLevel)
        assertEquals(0, dead.victim.actor.hp.value)
        assertEquals(0.0, dead.victim.movementLeft)
        assertTrue(dead.victim.death.dead)
        assertTrue(dead.victim.actor.activeConcentrations.isEmpty())
        assertNull(dead.awaitingConcentration)
        assertThrows(IllegalArgumentException::class.java) { dead.step(fatigue) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun oneRecoveryRemovesOneLevelAndMovementIsRecalculatedOnce() {
        val tired = initial().step(fatigue).step(fatigue)
        val recovery = Effect.RemoveCondition(Condition.EXHAUSTION)
        val less = tired.step(recovery)
        val order = TurnOrder.roll(listOf(InitiativeEntry(target, 10), InitiativeEntry(source, 0)), less) { 10 }
        assertEquals(1, less.victim.exhaustionLevel)
        assertEquals(25.0, order.startTurn(less, 30.0).victim.movementLeft)
        assertEquals(0.0, order.startTurn(less, 4.0).victim.movementLeft)
        val clear = less.step(recovery)
        assertEquals(0, clear.victim.exhaustionLevel)
        assertFalse(Condition.EXHAUSTION in clear.victim.conditions)
        assertEquals(30.0, order.startTurn(clear, 30.0).victim.movementLeft)
    }

    @Test
    fun concentrationAdvantageDoesNotLeakToOrdinarySavesOrInitiative() {
        val buffs = listOf(Modifier.ConcentrationAdvantage, Modifier.ConcentrationAdvantage)
        val active = initial(fighter(target, modifiers = buffs)).step(focus).step(fatigue)
        faces.addAll(listOf(4, 7, 12))
        assertEquals(2, active.step(save).test!!.total)
        val order = TurnOrder.roll(listOf(InitiativeEntry(target, 0), InitiativeEntry(source, 0)), active) { 10 }
        assertEquals(8, order.entries.single { it.actor == target }.total)
        val pending = active.step(damage(1))
        val success = engine.concentrationSave(pending, target, pending.version, 0)
        assertTrue(success.test!!.success)
        assertEquals(10, success.test!!.total)
        assertEquals(listOf(20, 20, 20), thrown)
    }

    @Test
    fun evenTwoSourcesOfAdvantageCancelWithOneDisadvantage() {
        val buffs = listOf(Modifier.ConcentrationAdvantage, Modifier.ConcentrationAdvantage, Modifier.Disadvantage)
        val pending = initial(fighter(target, modifiers = buffs)).step(focus).step(damage(1))
        faces.add(9)
        val failed = engine.concentrationSave(pending, target, pending.version, 0)
        assertFalse(failed.test!!.success)
        assertTrue(failed.victim.actor.activeConcentrations.isEmpty())
        assertEquals(listOf(20), thrown)
    }
}
