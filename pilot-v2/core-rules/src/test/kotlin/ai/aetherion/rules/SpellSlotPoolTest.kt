package ai.aetherion.rules

import ai.aetherion.domain.SpellCircle
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Four rule entry points must agree on capacity and never repair corrupt input by applying a benefit. */
internal class SpellSlotPoolTest : ArcaneRecoveryFixture() {
    private val first = Resource(Pool.SPELL_SLOT, 1)

    @Test
    fun spendingAndRestRejectCorruptUnrelatedCirclesBeforeChangingAnything() {
        for (invalid in listOf(withSlots(slot(1, 1, 2), slot(2, 2, 1)), withSlots(slot(1, 1, 2), slot(2, 1), slot(2, 1)))) {
            assertThrows(IllegalArgumentException::class.java) { invalid.adjust(first, 1, true) }
            assertThrows(IllegalArgumentException::class.java) { completed(invalid).recoverFeatures(invalid, profile) }
            assertEquals(1, invalid.actor.slots.first().used.value)
        }
    }

    @Test
    fun exactRecoveryRejectsOverdrawWhileAnUpToEffectOnlyRestoresExpendedSlots() {
        val actor = withSlots(slot(2, 1, 2), slot(1, 1, 3))
        val rest = completed(actor)
        assertThrows(IllegalArgumentException::class.java) { feature.recover(rest, actor, selection(2 to 1, 1 to 2)) }
        val restored = actor.adjust(first, Int.MAX_VALUE, false)
        assertEquals(listOf(slot(2, 1, 2), slot(1, 0, 3)), restored.actor.slots)
        assertEquals(actor.actor, restored.adjust(first, 1, true).actor)
        assertEquals(1, feature.uses(actor).left)
    }

    @Test
    fun lastAvailableSlotCannotWrapAroundAtTheIntegerLimit() {
        val original = withSlots(slot(1, Int.MAX_VALUE - 1, Int.MAX_VALUE))
        val full = original.adjust(first, 1, true)
        assertEquals(Int.MAX_VALUE, full.actor.slots.single().used.value)
        assertThrows(IllegalArgumentException::class.java) { full.adjust(first, 1, true) }
        assertThrows(IllegalArgumentException::class.java) { original.adjust(first, Int.MAX_VALUE, true) }
        assertThrows(IllegalArgumentException::class.java) { original.adjust(first, 0, true) }
        assertEquals(Int.MAX_VALUE - 1, original.actor.slots.single().used.value)
    }

    @Test
    fun absentCircleCannotBeCreatedAndSpendingCannotExceedCapacity() {
        val actor = withSlots(slot(2, 1, 2))
        assertThrows(IllegalArgumentException::class.java) { actor.adjust(first, 1, false) }
        assertThrows(IllegalArgumentException::class.java) { actor.adjust(Resource(Pool.SPELL_SLOT, 2), 2, true) }
        assertEquals(SpellCircle(2), actor.actor.slots.single().circle)
    }
}
