package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class JackOfAllTradesTest {
    @Test
    fun expertiseRequiresTwoDistinctTrainedBardSkills() {
        val first = growthSheet(ClassBasis.BARD)
        val gain = LevelGain.award(first, false) { error("No roll expected") }
        val skills = first.proficientSkills.take(2)
        val second = growthSheet(ClassBasis.BARD, gain.copy(bardExpertise = skills))
        for (skill in skills) assertEquals(second.abilityModifier(skill.usual) + 4, second.skills().bonus(skill))
        val untrained = Skill.entries.first { it !in first.proficientSkills }
        for (bad in listOf(listOf(skills.first(), skills.first()), listOf(skills.first(), untrained))) {
            assertThrows(IllegalArgumentException::class.java) { growthSheet(ClassBasis.BARD, gain.copy(bardExpertise = bad)) }
        }
    }

    @Test
    fun newBardReceiptsGrantHalfProficiencyOnlyToUntrainedSkills() {
        val first = growthSheet(ClassBasis.BARD)
        val receipt = LevelGain.award(first, false) { error("No roll expected") }
        assertTrue(receipt.jackOfAllTrades == true)
        val second = growthSheet(ClassBasis.BARD, receipt)
        val untrained = Skill.entries.first { it !in second.proficientSkills }
        val trained = second.proficientSkills.first()
        assertEquals(second.abilityModifier(untrained.usual) + 1, second.skills().bonus(untrained))
        assertEquals(second.abilityModifier(trained.usual) + 2, second.skills().bonus(trained))
        assertEquals(first.abilityModifier(untrained.usual), first.skills().bonus(untrained))
        assertEquals(first.savingThrowBonus(CheckAbility.DEX), second.savingThrowBonus(CheckAbility.DEX))
    }

    @Test
    fun legacyReceiptsKeepTheirOriginalBonuses() {
        val first = growthSheet(ClassBasis.BARD)
        val legacy = LevelGain(null, LevelGain.fixedGain(first))
        val second = growthSheet(ClassBasis.BARD, legacy)
        val untrained = Skill.entries.first { it !in second.proficientSkills }
        assertEquals(second.abilityModifier(untrained.usual), second.skills().bonus(untrained))
        assertFalse(trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(legacy).has("jackOfAllTrades"))
        for (basis in ClassBasis.entries.filter { it != ClassBasis.BARD }) {
            assertEquals(null, LevelGain.award(growthSheet(basis), false) { error("No roll expected") }.jackOfAllTrades)
        }
    }
}
