package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** External audit tests. Red cases describe missing behavior at the dev.10 engine boundary. */
class MonsterBookProbeTest : CombatFixture() {
    private val reverse = Trigger(target, source, turn)
    private val closer = Point3(5.0, 0.0, 0.0)
    private val fear = Effect.ApplyCondition(Condition.FRIGHTENED)
    private val poison = Effect.DealDamage(WeaponStrike(DamageType.POISON, null, 5))

    private fun afraid() = initial(fighter(target, hp = 6).relocated(point = Point3(10.0, 0.0, 0.0))).step(fear)

    private fun skeleton() = initial(
        fighter(target, hp = 13).tweaked(form = requireNotNull(catalog.findRecord(BlueprintId("monster:skeleton"))?.facts?.monster)),
    )

    @Test
    fun frightenedAtLowHpDoesNotPenalizeSavingThrow() {
        faces.addAll(listOf(12, 2))
        val state = afraid().step(Effect.SavingThrow(2, DifficultyClass(14)))
        assertEquals(14, requireNotNull(state.test).total)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun sourceInPlainSightAttackUsesLowerDie() {
        faces.addAll(listOf(17, 4))
        val state = afraid().step(shot, reverse)
        assertEquals(4, requireNotNull(state.test).natural)
    }

    @Test
    fun sourceInPlainSightAbilityCheckUsesLowerDie() {
        faces.addAll(listOf(17, 4))
        val state = afraid().step(Effect.CheckCoverAndLineOfSight(shot.path), reverse)
            .step(Effect.AbilityCheck(0, DifficultyClass(10)), reverse)
        assertEquals(4, requireNotNull(state.test).natural)
    }

    @Test
    fun noWillingApproachToSource() {
        val state = afraid()
        assertThrows(IllegalArgumentException::class.java) { state.step(Effect.MoveActor(closer), self) }
    }

    @Test
    fun forcedApproachIsPossible() {
        val after = afraid().step(Effect.ForcedMovement(closer, Feet(5)))
        assertEquals(closer, after.victim.point)
    }

    @Test
    fun skeletonCannotBePoisoned() {
        assertFalse(Condition.POISONED in skeleton().step(Effect.ApplyCondition(Condition.POISONED)).victim.conditions)
    }

    @Test
    fun skeletonCannotGainExhaustion() {
        assertEquals(0, skeleton().step(Effect.ApplyCondition(Condition.EXHAUSTION)).victim.exhaustionLevel)
    }

    @Test
    fun skeletonFormAlonePreventsPoisonDamage() {
        assertEquals(13, skeleton().step(poison).victim.actor.hp.value)
    }

    @Test
    fun explicitDamageImmunityWorks() {
        val state = initial(fighter(target, 13, listOf(Modifier.Immune(DamageType.POISON))))
        assertEquals(13, state.step(poison).victim.actor.hp.value)
    }
}
