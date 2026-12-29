package ai.aetherion.domain

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CharacterNumbersTest {
    @Test
    fun `every legal ability score matches the published table including negative odd scores`() {
        val table = listOf(
            -5, -4, -4, -3, -3, -2, -2, -1, -1, 0,
            0, 1, 1, 2, 2, 3, 3, 4, 4, 5,
            5, 6, 6, 7, 7, 8, 8, 9, 9, 10,
        )
        table.forEachIndexed { index, expected ->
            assertEquals(expected, AbilityScore(index + 1).modifier(), "Ability score ${index + 1}")
        }
    }

    @Test
    fun `every legal character level matches the published proficiency table`() {
        val table = listOf(2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6)
        table.forEachIndexed { index, expected ->
            assertEquals(expected, CharacterLevel(index + 1).proficiencyBonus(), "Character level ${index + 1}")
        }
    }

    @Test
    fun `catalog placeholders and invalid mechanical ranges cannot execute formulas`() {
        listOf(0, 31, Int.MAX_VALUE).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { AbilityScore(invalid).modifier() }
        }
        listOf(Int.MIN_VALUE, -1).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { AbilityScore(invalid) }
        }
        listOf(Int.MIN_VALUE, -1, 0, 21, Int.MAX_VALUE).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { CharacterLevel(invalid) }
        }
    }
}
