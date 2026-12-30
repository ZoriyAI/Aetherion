package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class SneakAttackTest {
    private val f = SneakAttackFixture

    @Test
    fun rogueLevelsOneThroughTwentyFollowTheWholePublishedTable() {
        for (level in 1..20) assertEquals((level + 1) / 2, SneakAttack(level, emptySet()).dice)
        for (level in listOf(Int.MIN_VALUE, -1, 0, 21, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { SneakAttack(level, emptySet()) }
        }
    }

    @Test
    fun requiresAConfirmedAttackHitBoundToTheExactActorTargetAndTurn() {
        val hit = f.hit()
        val test = requireNotNull(hit.test)
        assertTrue(f.feature.eligible(hit, f.trigger))
        for (invalid in listOf(
            hit.copy(test = null),
            hit.copy(test = test.copy(kind = RollKind.SAVING_THROW)),
            hit.copy(test = test.copy(success = false)),
            hit.copy(sight = null),
            f.hit(f.state(), 1),
        )) {
            assertFalse(f.feature.eligible(invalid, f.trigger))
        }
        for (trigger in listOf(
            f.trigger.copy(source = f.ally),
            f.trigger.copy(target = f.ally),
            f.trigger.copy(turn = TurnId("another-turn")),
            f.trigger.copy(source = ActorId("absent")),
        )) {
            assertFalse(f.feature.eligible(hit, trigger))
            assertThrows(IllegalArgumentException::class.java) { f.engine().apply(hit, trigger, f.damage()) }
        }
        val missingTarget = f.trigger.copy(target = ActorId("absent"))
        assertFalse(f.feature.eligible(hit, missingTarget))
        assertThrows(NoSuchElementException::class.java) { f.engine().apply(hit, missingTarget, f.damage()) }
    }

    @Test
    fun actualAdvantageWorksWithoutAnAllyButNeutralAndDisadvantageDoNot() {
        val alone = SneakAttack(1, emptySet())
        assertFalse(alone.eligible(f.hit(), f.trigger))
        val advantage = f.hit(f.modify(f.state(), Modifier.Advantage), 15, 17)
        assertTrue(alone.eligible(advantage, f.trigger))
        assertTrue(requireNotNull(advantage.test).advantage)
        val disadvantage = f.hit(f.modify(f.state(), Modifier.Disadvantage), 15, 17)
        assertTrue(requireNotNull(disadvantage.test).disadvantage)
        assertFalse(f.feature.eligible(disadvantage, f.trigger))
        val cancelled = f.hit(f.modify(f.state(), Modifier.Advantage, Modifier.Disadvantage), 15)
        assertFalse(requireNotNull(cancelled.test).advantage)
        assertFalse(requireNotNull(cancelled.test).disadvantage)
        assertFalse(alone.eligible(cancelled, f.trigger))
        assertTrue(f.feature.eligible(cancelled, f.trigger))
    }

    @Test
    fun allyMustBeAnotherLivingCapableCreatureWithinFiveFeet() {
        val hit = f.hit()
        for (ids in listOf(emptySet(), setOf(f.rogue), setOf(f.target), setOf(ActorId("absent")))) {
            assertFalse(SneakAttack(1, ids).eligible(hit, f.trigger))
        }
        val ally = hit.fighters.getValue(f.ally)
        val blocked = listOf(
            ally.copy(point = Point3(0.0, 0.0, 0.0)),
            ally.let { it.changeHealth(HealthChange.Damage(it.actor.hp.value)) },
            ally.changeHealth(HealthChange.Death),
        ) + listOf(
            Condition.INCAPACITATED,
            Condition.STUNNED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.UNCONSCIOUS,
        ).map { ally.copy(conditions = setOf(it)) }
        for (unit in blocked) assertFalse(f.feature.eligible(hit.replace(unit), f.trigger))
        assertTrue(f.feature.eligible(hit.replace(ally.copy(conditions = setOf(Condition.PRONE, Condition.BLINDED))), f.trigger))
        val diagonal = hit.replace(ally.copy(point = Point3(5.0, 5.0, 0.0)))
        assertTrue(f.feature.eligible(diagonal, f.trigger))
        assertFalse(f.feature.eligible(diagonal.copy(metric = DistanceMetric.EUCLIDEAN_3D), f.trigger))
    }

    @Test
    fun acceptanceRechecksEligibilityAndCurrentArmorBeforeRollingOrSpending() {
        val hit = f.hit()
        val target = hit.fighters.getValue(f.target)
        val armored = hit.replace(target.copy(modifiers = mapOf(ModifierId("shield") to Modifier.AcBonus(10))))
        val allyMoved = hit.replace(hit.fighters.getValue(f.ally).copy(point = Point3(0.0, 0.0, 0.0)))
        for (invalid in listOf(armored, allyMoved)) {
            assertFalse(f.feature.eligible(invalid, f.trigger))
            assertThrows(IllegalArgumentException::class.java) { f.engine().apply(invalid, f.trigger, f.damage()) }
            assertTrue(invalid.sneakAttackUsed.isEmpty())
        }
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(hit, f.trigger, Effect.DealDamage(f.strike, sneak = f.feature))
        }
        val critical = f.hit(f.state(), 20)
        assertTrue(f.feature.eligible(critical.replace(armored.fighters.getValue(f.target)), f.trigger))
    }
}
