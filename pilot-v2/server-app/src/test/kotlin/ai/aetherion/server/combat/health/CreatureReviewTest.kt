package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.Condition
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Passage
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.PassageStep
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Travel
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CreatureReviewTest : CombatFixture() {
    private val afraid = Effect.ApplyCondition(Condition.FRIGHTENED)
    private val wall = Effect.CheckCoverAndLineOfSight(SightLine(Cover.TOTAL, false))
    private val reverse = Trigger(target, source, turn)
    private val hidden = Effect.SavingThrow(0, DifficultyClass(12), SaveAbility.DEX)
    private fun facts(id: String) = requireNotNull(catalog.findRecord(BlueprintId("monster:" + id))?.facts?.monster)

    @Test
    fun noRollUntilAnIndependentSourceIsLocated() {
        val third = ActorId("witness")
        val base = initial().step(afraid)
        val state = base.copy(fighters = base.fighters + (third to fighter(third)))
        val attack = Trigger(target, third, turn)
        assertThrows(IllegalArgumentException::class.java) { state.step(shot, attack) }
        assertTrue(thrown.isEmpty())
        faces.addAll(listOf(18, 3, 13))
        val seen = state.step(Effect.CheckCoverAndLineOfSight(shot.path), reverse)
        assertEquals(3, seen.step(shot, attack).test?.natural)
        assertEquals(13, seen.step(wall, reverse).step(shot, attack).test?.natural)
        val moved = seen.step(Effect.ForcedMovement(Point3(5.0, 0.0, 0.0), Feet(5)))
        assertTrue(moved.lines.isEmpty())
    }

    @Test
    fun blockedSightDoesNotPermitApproachEvenBeforeFirstStep() {
        val base = initial(fighter(target).relocated(point = Point3(10.0, 0.0, 0.0))).copy(metric = DistanceMetric.TACTICAL_GRID_5FT)
        val state = base.step(afraid).step(wall, reverse)
        val step = PassageStep(Point3(5.0, 0.0, 0.0), false, emptyList())
        val path = Passage(target, turn, Travel.Walk, listOf(step))
        val resolver = PassageEngine(engine)
        assertThrows(IllegalArgumentException::class.java) { resolver.begin(state, path) }
        val forced = resolver.begin(state, path.copy(travel = Travel.Displacement(Feet(5))))
        assertEquals(step.to, forced.state.victim.point)
        assertEquals(30.0, forced.state.victim.movementLeft)
    }

    @Test
    fun independentSourcesAndCancellation() {
        val third = ActorId("other")
        val base = initial(fighter(target, modifiers = listOf(Modifier.Advantage))).step(afraid)
        val state = base.copy(fighters = base.fighters + (third to fighter(third)))
            .step(afraid, Trigger(third, target, turn))
            .step(wall, Trigger(target, third, turn))
        faces.addAll(listOf(11, 4, 16))
        assertEquals(11, state.step(shot, reverse).test?.natural)
        val first = state.victim.instancesOf(Condition.FRIGHTENED).single { it.source == source }
        val remaining = state.step(Effect.RemoveCondition(Condition.FRIGHTENED, first))
        assertEquals(16, remaining.step(shot, reverse).test?.natural)
    }

    @Test
    fun saveIsNotAnAbilityCheckAndAutoFailureUsesNoDie() {
        val frozen = initial().step(Effect.ApplyCondition(Condition.PARALYZED))
        val result = requireNotNull(frozen.step(hidden).test)
        assertTrue(result.automaticFailure)
        assertNull(result.natural)
        assertTrue(thrown.isEmpty())
        faces.addAll(listOf(13, 19, 3))
        assertTrue(frozen.step(hidden.copy(ability = SaveAbility.WIS)).test!!.success)
        assertFalse(initial().step(Effect.ApplyCondition(Condition.RESTRAINED)).step(hidden).test!!.success)
    }

    @Test
    fun formGrantsOnlyReviewedDefensesAndLosesThemOnReturn() {
        val cold = Effect.DealDamage(WeaponStrike(DamageType.COLD, null, 9))
        val transformed = initial().step(Effect.TransformEntity(BlueprintId("monster:balor"))).step(afraid)
        assertFalse(Condition.FRIGHTENED in transformed.victim.conditions)
        assertEquals(4, transformed.step(cold).impact?.taken)
        val original = transformed.step(Effect.TransformEntity(null)).step(afraid)
        assertTrue(Condition.FRIGHTENED in original.victim.conditions)
        assertEquals(9, original.step(cold).impact?.taken)
        val onlyPoison = initial(fighter(target, modifiers = listOf(Modifier.Immune(DamageType.POISON))))
        assertTrue(Condition.POISONED in onlyPoison.step(Effect.ApplyCondition(Condition.POISONED)).victim.conditions)
    }

    @Test
    fun bloodiedBerserkerBenefitsOnSaveButNotAbilityCheck() {
        val body = fighter(target, 15).tweaked(creature = CreatureState(facts("berserker")))
        faces.addAll(listOf(3, 16, 5, 4))
        assertTrue(initial(body).step(hidden).test!!.success)
        assertEquals(5, initial(body).step(Effect.AbilityCheck(0, DifficultyClass(10)), reverse).test?.natural)
        assertFalse(initial(body).step(Effect.Heal(1)).step(hidden).test!!.success)
    }
}
