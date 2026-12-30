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

/** Independent examples cover training, level boundaries and DC versus damage/healing. */
internal class AbilityRollTest {
    @Test
    fun trainingAppliesOnceAndLeavesTheRawAbilityIntact() {
        for ((level, total) in listOf(1 to -1, 4 to -1, 5 to 0, 9 to 1, 13 to 2, 17 to 3, 20 to 3)) {
            val roll = AbilityRoll(AbilityScore(5).modifier(), CharacterLevel(level).proficiencyBonus())
            assertEquals(-3, roll.modifier)
            assertEquals(-3, roll.bonus(proficient = false))
            assertEquals(total, roll.bonus(proficient = true))
            assertEquals(total, roll.trainedBonus)
            assertEquals(DifficultyClass(8 + total), roll.saveDc)
        }
    }

    @Test
    fun actorLimitsIncludeTheHighestReviewedMonsterBonusWithoutRaisingHeroLimits() {
        assertEquals(DifficultyClass(5), AbilityRoll(-5, 2).saveDc)
        assertEquals(DifficultyClass(27), AbilityRoll(10, 9).saveDc)
        assertEquals(6, CharacterLevel(20).proficiencyBonus())
    }

    @Test
    fun rejectsUnreviewedBonusesAndImpossibleAbilityModifiers() {
        listOf(-6, 11, Int.MAX_VALUE).forEach { assertThrows(IllegalArgumentException::class.java) { AbilityRoll(it, 2) } }
        listOf(0, 1, 10, Int.MAX_VALUE).forEach { assertThrows(IllegalArgumentException::class.java) { AbilityRoll(0, it) } }
    }
}
