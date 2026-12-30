package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ModifierId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CombatantReadIsolationTest {
    @Test
    fun `returned collections stay read only after projection and engine transitions`() {
        for (transition in transitions()) {
            val original = populated()
            val owner = transition(original)
            val expected = transition(populated())
            assertNotEquals(original, owner)
            val probe = CombatantReadProbe(original, populated(), owner, expected)
            probe.resources()
            probe.modifiers()
            probe.conditions()
            probe.instances()
        }
    }

    @Test
    fun `value equality and hash ignore collection insertion order after transitions`() {
        val original = populated()
        val reordered = original.copy(
            resources = original.resources.entries.reversed().associate { it.toPair() },
            modifiers = original.modifiers.entries.reversed().associate { it.toPair() },
            conditions = original.conditions.reversed().toSet(),
            conditionInstances = original.recordedConditionInstances().reversed().toSet(),
        )
        assertEquals(original, reordered)
        assertEquals(original.hashCode(), reordered.hashCode())
        assertEquals(setOf(original), setOf(reordered))
        assertEquals("retained", mapOf(original to "retained")[reordered])
    }

    private fun populated(): Combatant = combatantTransitionCaster()
        .withReadiedResource(Resource(Pool.BONUS_ACTION), Counter(1, 1))
        .withModifier(ModifierId("second-ward"), Modifier.Disadvantage)
        .applyInstance(ConditionInstance(Condition.BLINDED, ActorId("sight-source"), 8))

    private fun transitions(): List<(Combatant) -> Combatant> = listOf(
        { it.withReadiedResource(Resource(Pool.ACTION), Counter(1, 1)) },
        { it.withModifier(ModifierId("third-ward"), Modifier.Flat(2)) },
        { it.adjust(Resource(Pool.BONUS_ACTION), 1, true) },
        { it.applyInstance(ConditionInstance(Condition.DEAFENED, ActorId("sound-source"), 9)) },
    )
}

private class CombatantReadProbe(
    private val original: Combatant,
    private val originalExpected: Combatant,
    private val owner: Combatant,
    private val expected: Combatant,
) {
    fun resources() {
        val returned = owner.resources as MutableMap<Resource, Counter>
        attempt { returned[Resource(Pool.SPELL_SLOT, 1)] = Counter(1, 1) }
        attempt { returned.clear() }
        attempt { returned.remove(Resource(Pool.REACTION)) }
        attempt { returned.entries.first().setValue(Counter(1, 1)) }
        attempt { returned.keys.clear() }
        attempt { returned.values.clear() }
    }

    fun modifiers() {
        val returned = owner.modifiers as MutableMap<ModifierId, Modifier>
        attempt { returned[ModifierId("injected")] = Modifier.AutoFail }
        attempt { returned.clear() }
        attempt { returned.entries.first().setValue(Modifier.AutoFail) }
        attempt { returned.keys.clear() }
    }

    fun conditions() {
        val returned = owner.conditions as MutableSet<Condition>
        attempt { returned.add(Condition.UNCONSCIOUS) }
        attempt { returned.remove(Condition.POISONED) }
        attempt { returned.clear() }
    }

    fun instances() {
        val returned = owner.recordedConditionInstances() as MutableSet<ConditionInstance>
        attempt { returned.add(ConditionInstance(Condition.UNCONSCIOUS, ActorId("injected-source"), 10)) }
        attempt { returned.remove(returned.first()) }
        attempt { returned.clear() }
    }

    private fun attempt(mutate: () -> Unit) {
        assertThrows(UnsupportedOperationException::class.java) { mutate() }
        assertEquals(expected, owner)
        assertEquals(expected.hashCode(), owner.hashCode())
        assertEquals(originalExpected, original)
        assertEquals(originalExpected.hashCode(), original.hashCode())
        assertEquals(expected.resources.keys, owner.resources.keys)
        assertEquals(expected.modifiers.keys, owner.modifiers.keys)
        assertEquals(expected.conditions, owner.conditions)
        assertEquals(expected.recordedConditionInstances(), owner.recordedConditionInstances())
        assertFalse(owner.resources.keys.any { it.pool == Pool.SPELL_SLOT })
    }
}
