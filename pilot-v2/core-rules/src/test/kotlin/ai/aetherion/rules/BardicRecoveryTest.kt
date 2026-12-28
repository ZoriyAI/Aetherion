package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.SpellCircle
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class BardicRecoveryTest : LongRestFixture() {
    private val pool = Resource(Pool.BARDIC_INSPIRATION)
    private fun depleted() = unit().copy(resources = unit().resources + (pool to Counter(0, 3)))

    @Test
    fun fontRestoresOnShortRestFromLevelFive() {
        val actor = depleted()
        assertEquals(actor, BardicInspiration(CharacterLevel(4), 3).afterShortRest(actor))
        val recovered = BardicInspiration(CharacterLevel(5), 3).afterShortRest(actor)
        assertEquals(Counter(3, 3), recovered.resources[pool])
        assertEquals(Counter(0, 3), actor.resources[pool])
    }

    @Test
    fun fontSpendsOneSlotWithoutSpendingAnAction() {
        val actor = depleted()
        val state = CombatState(mapOf(owner to actor))
        val feature = BardicInspiration(CharacterLevel(5), 3)
        val next = feature.recoverWithSlot(state, owner, SpellCircle(1)).fighters.getValue(owner)
        assertEquals(Counter(1, 3), next.resources[pool])
        assertEquals(3, next.actor.slots.single().used.value)
        assertEquals(actor.resources - pool, next.resources - pool)
        assertThrows(IllegalArgumentException::class.java) {
            feature.recoverWithSlot(CombatState(mapOf(owner to next)), owner, SpellCircle(1))
        }
        assertThrows(IllegalArgumentException::class.java) {
            BardicInspiration(CharacterLevel(4), 3).recoverWithSlot(state, owner, SpellCircle(1))
        }
    }

    @Test
    fun superiorInspirationRestoresOnlyUpToTwoUses() {
        val actor = depleted()
        assertEquals(actor, BardicInspiration(CharacterLevel(17), 3).atInitiative(actor))
        val feature = BardicInspiration(CharacterLevel(18), 3)
        val restored = feature.atInitiative(actor)
        assertEquals(Counter(2, 3), restored.resources[pool])
        assertEquals(restored, feature.atInitiative(restored))
    }
}
