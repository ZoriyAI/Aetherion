package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class SecondWindTest : LongRestFixture() {
    private val feature = SecondWind(CharacterLevel(2))

    @Test
    fun failingByOneRetainsTheEntireCombatantAndMeetingDcCostsExactlyOneUse() {
        val actor = unit()
        val dice = DicePort { sides ->
            assertEquals(d10, sides)
            4
        }
        val miss = feature.tacticalMind(actor, 10, 15, dice)
        assertEquals(actor, miss.actor)
        assertEquals(14, miss.total)
        assertFalse(miss.success)
        val hit = feature.tacticalMind(actor, 11, 15, dice)
        assertEquals(15, hit.total)
        assertTrue(hit.success)
        val paid = actor.resources + (Resource(Pool.SECOND_WIND) to Counter(1, 2))
        assertEquals(actor.copy(resources = paid), hit.actor)
        val retry = feature.tacticalMind(hit.actor, 10, 15, dice)
        assertEquals(hit.actor, retry.actor)
    }

    @Test
    fun noRollOnSuccessEmptyStockWrongMaximumOrFirstLevel() {
        val actor = unit()
        val never = DicePort { error("No eligible check") }
        val low = SecondWind(CharacterLevel(1))
        assertThrows(IllegalArgumentException::class.java) { low.tacticalMind(actor, 1, 15, never) }
        assertThrows(IllegalArgumentException::class.java) { feature.tacticalMind(actor, 15, 15, never) }
        for (invalid in listOf(Counter(0, 2), Counter(3, 3))) {
            val spent = actor.copy(resources = actor.resources + (Resource(Pool.SECOND_WIND) to invalid))
            assertThrows(IllegalArgumentException::class.java) { feature.tacticalMind(spent, 1, 15, never) }
        }
    }
}
