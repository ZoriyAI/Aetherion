package ai.aetherion.rules

import ai.aetherion.domain.Condition
import ai.aetherion.domain.ModifierId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Incoming mutable collections must not remain aliases of assembled or situational projections. */
internal class CombatantSnapshotTest {
    @Test
    fun `assembly snapshots mutable collections before their owner changes them`() {
        val source = combatantTransitionCaster()
        val conditions = source.conditions.toMutableSet()
        val instances = source.recordedConditionInstances().toMutableSet()
        val resources = source.resources.toMutableMap()
        val modifiers = source.modifiers.toMutableMap()
        val assembled = CombatantFactory.assemble(
            actor = source.actor,
            ac = source.ac,
            point = source.point,
            movementLeft = source.movementLeft,
            conditions = conditions,
            conditionInstances = instances,
            resources = resources,
            modifiers = modifiers,
        )

        conditions.clear()
        conditions += Condition.UNCONSCIOUS
        instances.clear()
        resources.clear()
        resources[Resource(Pool.SPELL_SLOT, 1)] = Counter(1, 1)
        modifiers.clear()
        modifiers[ModifierId("later")] = Modifier.Disadvantage

        assertEquals(source.conditions, assembled.conditions)
        assertEquals(source.recordedConditionInstances(), assembled.recordedConditionInstances())
        assertEquals(source.resources, assembled.resources)
        assertEquals(source.modifiers, assembled.modifiers)
        assertEquals(source.actor, assembled.actor)
        assertEquals(false, assembled.unableToAct)
        assertEquals(false, assembled.isUnconsciousFromHp())
    }

    @Test
    fun `situational projection snapshots its mutable modifier input`() {
        val source = combatantTransitionCaster()
        val key = ModifierId("situational")
        val modifiers = mutableMapOf<ModifierId, Modifier>(key to Modifier.Disadvantage)
        val projected = source.withSituationalModifiers(modifiers)

        modifiers.clear()
        modifiers[key] = Modifier.Advantage

        assertEquals(mapOf(key to Modifier.Disadvantage), projected.modifiers)
        assertEquals(mapOf(ModifierId("ward") to Modifier.Advantage), source.modifiers)
        assertEquals(source.actor, projected.actor)
        assertEquals(source.conditions, projected.conditions)
        assertEquals(source.resources, projected.resources)
    }
}
