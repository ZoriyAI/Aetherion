package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CharacterSheetInputTest {
    private val basis = ClassBasis.FIGHTER
    private val input = characterInput(basis)

    @Test
    fun inputRoundTripPreservesEveryPlayerDecision() {
        val encoded = trialJson.writeValueAsString(input)
        val restored = trialJson.readValue(encoded, CharacterSheetInput::class.java)
        assertEquals(input, restored)
        assertEquals(18, restored.build(hero(basis)).armorClass.value)
        assertEquals(input, trialJson.readValue(trialJson.writeValueAsString(restored), CharacterSheetInput::class.java))
    }

    @Test
    fun malformedScoresAndChoicesCannotBecomeASheet() {
        val bad = listOf(
            input.copy(strength = 0), input.copy(dexterity = 21), input.copy(constitution = -1),
            input.copy(intelligence = 31), input.copy(wisdom = 0), input.copy(charisma = 21),
            input.copy(classSkills = emptyList()), input.copy(classSkills = listOf(Skill.ARCANA, Skill.STEALTH)),
            input.copy(classSkills = listOf(Skill.PERCEPTION, Skill.PERCEPTION)),
            input.copy(expertise = listOf(Skill.PERCEPTION)), input.copy(armor = HeroArmor.SHIELD),
        )
        bad.forEach { candidate -> assertThrows(IllegalArgumentException::class.java) { candidate.build(hero(basis)) } }
    }

    @Test
    fun missingAndNullRequiredFieldsAndForgedBonusesAreRejectedAtTheJsonBoundary() {
        val encoded = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(input)
        encoded.remove("strength")
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException::class.java) {
            trialJson.treeToValue(encoded, CharacterSheetInput::class.java)
        }
        val forged = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(input).put("hp", 900)
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException::class.java) {
            trialJson.treeToValue(forged, CharacterSheetInput::class.java)
        }
        val absent = trialJson.valueToTree<com.fasterxml.jackson.databind.node.ObjectNode>(input).putNull("shield")
        assertThrows(com.fasterxml.jackson.core.JsonProcessingException::class.java) {
            trialJson.treeToValue(absent, CharacterSheetInput::class.java)
        }
        val armor = input.copy(armor = null)
        assertEquals(armor, trialJson.readValue(trialJson.writeValueAsString(armor), CharacterSheetInput::class.java))
    }

    @Test
    fun buildingSnapshotsDoesNotRetainTheCallersMutableSkillLists() {
        val skills = mutableListOf(Skill.PERCEPTION, Skill.SURVIVAL)
        val sheet = input.copy(classSkills = skills).build(hero(basis))
        skills[0] = Skill.ATHLETICS
        assertTrue(Skill.PERCEPTION in sheet.proficientSkills)
        assertFalse(Skill.ATHLETICS in sheet.classSkills)
        assertEquals(3, sheet.skills().bonus(Skill.PERCEPTION))
    }

    @Test
    fun renamingTwoWorldsDoesNotChangeNumbersAndOneAbilityChangeDoes() {
        val first = input.build(TrialHero("first", "Dockhand", basis, "Floating city"))
        val second = input.build(TrialHero("second", "Engineer", basis, "Orbital station"))
        assertEquals(first.maximumHp, second.maximumHp)
        assertEquals(first.armorClass, second.armorClass)
        assertEquals(first.skills().bonus(Skill.PERCEPTION), second.skills().bonus(Skill.PERCEPTION))
        listOf("first", "second").forEach { seat ->
            val changed = input.copy(constitution = 16).build(TrialHero(seat, "Another hero", basis, null))
            assertEquals(first.maximumHp.value + 1, changed.maximumHp.value)
            assertEquals(
                first.savingThrowBonus(ai.aetherion.rules.CheckAbility.CON) + 1,
                changed.savingThrowBonus(ai.aetherion.rules.CheckAbility.CON),
            )
        }
    }
}
