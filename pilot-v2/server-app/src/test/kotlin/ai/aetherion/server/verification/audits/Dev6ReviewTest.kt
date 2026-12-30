package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class Dev6ReviewTest : CombatFixture() {
    @Test
    fun criticalRollsTwoIndependentDiceAndOneFlatBonus() {
        faces.addAll(listOf(20, 2, 7))
        val result = initial().step(shot).step(hit)
        assertEquals(listOf(20, 8, 8), thrown)
        assertEquals(18, result.victim.actor.hp.value)
    }

    @Test
    fun totalTwentyDoesNotChangeACleanHitIntoACrit() {
        faces.addAll(listOf(15, 4))
        val attack = initial().step(shot)
        assertEquals(20, attack.test!!.total)
        assertFalse(attack.test!!.critical)
        assertEquals(23, attack.step(hit).victim.actor.hp.value)
        assertEquals(listOf(20, 8), thrown)
    }

    @Test
    fun paralyzedAtFiveFeetRequiresAHitAndNotANaturalTwenty() {
        val asleep = initial(fighter(target).relocated(point = Point3(5.0, 0.0, 0.0)))
            .step(Effect.ApplyCondition(Condition.PARALYZED))
        faces.addAll(listOf(1, 1, 8, 13, 8, 13))
        val miss = asleep.step(shot).test!!
        assertFalse(miss.success || miss.critical)
        assertTrue(asleep.step(shot).test!!.critical)
        val pushed = asleep.step(Effect.ForcedMovement(Point3(10.0, 0.0, 0.0), Feet(5)))
        assertFalse(pushed.step(shot).test!!.critical)
    }

    @Test
    fun fullCoverRejectsDirectTargetBeforeAnyDieIsRolled() {
        val blocked = Effect.AttackRoll(100, SightLine(Cover.TOTAL, false))
        assertThrows(IllegalArgumentException::class.java) { initial().step(blocked) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun voluntaryStepAndPushCurrentlyDoNotOpenAnAutomaticWindowWithoutThreatContext() {
        val s = initial(fighter(target).relocated(point = Point3(5.0, 0.0, 0.0)))
        val end = Point3(10.0, 0.0, 0.0)
        val walk = s.step(Effect.MoveActor(end), self)
        val shove = s.step(Effect.ForcedMovement(end, Feet(5)))
        assertNull(walk.window)
        assertNull(shove.window)
        assertEquals(25.0, walk.victim.movementLeft)
        assertEquals(30.0, shove.victim.movementLeft)
    }

    @Test
    fun existingWindowChargesTheResponderEvenIfTheProvokerHasNoReaction() {
        val drained = initial().step(Effect.SpendResource(reaction), Trigger(source, source, turn))
        val offered = drained.step(Effect.OpenReactionWindow(shot, againstProvoker = true))
        val declined = engine.respond(offered, target, offered.version, false)
        assertEquals(1, declined.victim.resources.getValue(reaction).left)
        assertTrue(thrown.isEmpty())
        faces.add(13)
        val accepted = engine.respond(offered, target, offered.version, true)
        assertEquals(Trigger(target, source, turn), accepted.test!!.trigger)
        assertEquals(0, accepted.victim.resources.getValue(reaction).left)
        assertThrows(IllegalArgumentException::class.java) { engine.respond(accepted, target, offered.version, true) }
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun groupInitiativeIsSharedAndAdvancingDoesNotRerollOrSkipFirst() {
        val entries = listOf(source, target).map { InitiativeEntry(it, 1, group = "twins") }
        val order = TurnOrder.roll(entries, initial()) {
            thrown.add(it.value)
            14
        }
        assertEquals(source, order.current)
        assertEquals(target, order.advance().current)
        assertEquals(source, order.advance().advance().current)
        assertEquals(2, order.advance().advance().round)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun poisonAndSurpriseDoNotStackAgainstInvisibleInitiative() {
        val unit = fighter(source).tweaked(conditions = setOf(Condition.POISONED, Condition.INVISIBLE))
        val entries = listOf(InitiativeEntry(source, 1, surprised = true), InitiativeEntry(target, 0))
        val order = TurnOrder.roll(entries, initial(attacker = unit)) {
            thrown.add(it.value)
            11
        }
        assertEquals(listOf(20, 20), thrown)
        assertEquals(12, order.entries.first().total)
    }

    @Test
    fun twoCastersRemainIndependentThroughReplacementAndIncapacitation() {
        val own = Trigger(source, source, turn)
        val first = initial().step(Effect.StartConcentration(SpellId("first")), own)
        val both = first.step(Effect.StartConcentration(SpellId("other")))
        val replaced = both.step(Effect.StartConcentration(SpellId("new")))
        assertEquals(listOf(SpellId("new")), replaced.victim.actor.activeConcentrations)
        val stopped = replaced.step(Effect.ApplyCondition(Condition.STUNNED))
        assertTrue(stopped.victim.actor.activeConcentrations.isEmpty())
        assertEquals(listOf(SpellId("first")), stopped.fighters.getValue(source).actor.activeConcentrations)
        assertNull(stopped.awaitingConcentration)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun concentrationUsesDamageAfterMitigationAndAnExplicitBonusDie() {
        val buff = listOf(Modifier.BonusDie(DieSides(4)), Modifier.Disadvantage, Modifier.Advantage)
        val concentrating = initial(fighter(target, modifiers = buff)).step(Effect.StartConcentration(SpellId("spell")))
        val protected = concentrating.step(Effect.GrantTempHp(100, true))
        val pending = protected.step(damage(23))
        assertEquals(11, pending.impact!!.concentrationDc!!.value)
        faces.addAll(listOf(8, 2))
        val kept = engine.concentrationSave(pending, target, pending.version, 1)
        assertEquals(11, kept.test!!.total)
        assertEquals(listOf(20, 4), thrown)
        assertTrue(kept.victim.actor.activeConcentrations.isNotEmpty())
        val next = kept.step(damage(80))
        assertEquals(30, next.impact!!.concentrationDc!!.value)
    }
}
