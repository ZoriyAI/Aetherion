package ai.aetherion.server

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellAreaSpec
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Flight
import ai.aetherion.rules.Placement
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Predicate
import ai.aetherion.rules.Resource
import ai.aetherion.rules.RuleError
import ai.aetherion.rules.SightLine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CombatWorldTest : CombatFixture() {
    @Test
    fun areaCentersUseAllThreeDimensionsAndClearPaths() {
        val spheres = SpellAreaSpec.MultipleSpheres(4, Feet(40))
        val centers = (0..3).map { Point3(0.0, 0.0, 100.0 * it) }
        val area = Placement(spheres, centers)
        assertFalse(area.contains(Point3(0.0, 0.0, 50.0)) { _, _ -> true })
        assertTrue(area.contains(Point3(0.0, 0.0, 140.0)) { _, _ -> true })
        assertFalse(area.contains(zero) { _, _ -> false })
        assertThrows(IllegalArgumentException::class.java) { Placement(spheres, centers.drop(1)) }
        val cubes = SpellAreaSpec.AdjoiningCubes(10, Feet(10))
        assertThrows(IllegalArgumentException::class.java) { Placement(cubes, listOf(zero, Point3(10.0, 10.0, 0.0))) }
        val stacked = Placement(cubes, listOf(zero, Point3(0.0, 0.0, 10.0)))
        assertTrue(stacked.contains(Point3(0.0, 0.0, 15.0)) { _, _ -> true })
        val scene = initial().step(Effect.AreaTemplate(area)).step(Effect.ApplyTerrainHazard(stacked, damage(7)))
        assertEquals(stacked, scene.hazards.single().placement)
        assertEquals(area, scene.areas.single())
    }

    @Test
    fun movementCoverAndFlight() {
        val start = initial().step(Effect.CheckCoverAndLineOfSight(SightLine(Cover.THREE_QUARTERS, false)))
        assertEquals(5, start.sight?.defenseBonus)
        val step = start.step(Effect.MoveActor(Point3(3.0, 0.0, 4.0), true))
        assertEquals(20.0, step.victim.movementLeft)
        val grappled = step.step(Effect.ApplyCondition(Condition.GRAPPLED))
        assertThrows(IllegalArgumentException::class.java) { grappled.step(Effect.MoveActor(zero)) }
        val forced = grappled.step(Effect.ForcedMovement(zero, Feet(5))).step(Effect.RemoveCondition(Condition.GRAPPLED))
        assertEquals(20.0, forced.victim.movementLeft)
        assertTrue(forced.victim.conditions.isEmpty())
        assertTrue(Flight(true, false, Feet(30)).falls(true))
        assertTrue(Flight(true, false, Feet(0)).falls(false))
        assertFalse(Flight(true, true, Feet(0)).falls(true))
        assertTrue(Flight(true, false, Feet(30)).falls(false, true))
    }

    @Test
    fun transformationsDoNotPromoteReferenceRecordsOrLoseConcentration() {
        val first = initial().step(Effect.StartConcentration(SpellId("first")))
        val focus = first.step(Effect.StartConcentration(SpellId("second")))
        assertThrows(IllegalArgumentException::class.java) { focus.step(Effect.TransformEntity(BlueprintId("monster:giant-fly"))) }
        val wolf = focus.step(Effect.TransformEntity(BlueprintId("monster:wolf")))
        assertEquals(listOf(SpellId("second")), wolf.victim.actor.activeConcentrations)
        assertTrue(wolf.victim.form != null)
        assertEquals(focus.victim, wolf.step(Effect.TransformEntity(null)).victim)
        assertTrue(wolf.step(Effect.BreakConcentration).victim.actor.activeConcentrations.isEmpty())
        assertTrue(wolf.step(Effect.ApplyCondition(Condition.STUNNED)).victim.actor.activeConcentrations.isEmpty())
    }

    @Test
    fun provenanceScopedKnowledgeAndTemporaryLight() {
        val id = EntityId("first-instance")
        val spawn = Effect.SpawnEntityFromBlueprint(BlueprintId("gear:tinderbox"), id)
        val bare = initial().step(spawn)
        assertThrows(IllegalArgumentException::class.java) { bare.step(spawn) }
        assertThrows(IllegalArgumentException::class.java) { initial().step(spawn.copy(blueprint = BlueprintId("monster:owl"))) }
        val reveal = bare.step(Effect.RevealObserverKnowledge(id))
        assertEquals(setOf(target to id), reveal.revealed)
        val light = LightEmitterComponent(Feet(20), Feet(40))
        val lit = reveal.step(Effect.AttachTemporaryComponent(id, light, 3))
        assertEquals(light, lit.effectiveItem(id, 2).get<LightEmitterComponent>())
        assertNull(lit.effectiveItem(id, 3).get<LightEmitterComponent>())
        val magic = MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.ACTIVE)
        val item = bare.entities.single().withComponent(magic)
        val next = bare.copy(entities = listOf(item)).step(Effect.MutateMagicState(id, true))
        assertEquals(magic.copy(suppressed = true), next.entities.single().get<MagicStateComponent>())
        val invalid = item.withComponent(magic.copy(nature = MagicNature.UNKNOWN))
        assertThrows(IllegalArgumentException::class.java) {
            bare.copy(entities = listOf(invalid)).step(Effect.MutateMagicState(id, false))
        }
    }

    @Test
    fun nestedEffectsAndResourcesAreBounded() {
        val slot = Resource(Pool.SPELL_SLOT, 1)
        val used = initial().step(Effect.SpendResource(slot))
        assertThrows(IllegalArgumentException::class.java) { used.step(Effect.SpendResource(slot)) }
        assertEquals(0, used.step(Effect.RestoreResource(slot)).victim.actor.slots.single().used.value)
        val down = used.step(Effect.ModifyMaxHp(-10)).step(damage(10))
        val branch = Effect.ConditionalBranch(Predicate.BLOODIED, Effect.Heal(3), null)
        assertEquals(13, down.step(branch).victim.actor.hp.value)
        val loop = (1..16).fold(branch) { effect, _ -> branch.copy(yes = effect) }
        assertThrows(RuleError.TriggerLoopDetected::class.java) { down.step(loop) }
    }
}
