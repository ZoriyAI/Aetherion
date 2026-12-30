package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.HitPoints
import ai.aetherion.rules.CharacterSheetDefense
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorCategory
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CharacterSheetTest {
    @Test
    fun eachClassUsesItsExactHitDieAndTwoSavingThrowProficiencies() {
        val hitDice = listOf(12, 8, 8, 8, 10, 8, 10, 10, 8, 6, 8, 6)
        val saves =
            listOf(
                "STR CON", "DEX CHA", "WIS CHA", "INT WIS", "STR CON", "STR DEX",
                "WIS CHA", "STR DEX", "DEX INT", "CON CHA", "WIS CHA", "INT WIS",
            )
        ClassBasis.entries.forEachIndexed { index, basis ->
            val sheet = characterInput(basis).build(hero(basis))
            assertEquals(1, sheet.level.value)
            assertEquals(2, sheet.proficiencyBonus)
            assertEquals(hitDice[index], sheet.hitDie.value)
            assertEquals(hitDice[index] + 2, sheet.maximumHp.value)
            assertEquals(saves[index].split(" ").toSet(), sheet.savingThrowProficiencies.map { it.name }.toSet())
            CheckAbility.entries.forEach { ability ->
                val proficiency = if (ability.name in saves[index].split(" ")) 2 else 0
                assertEquals(sheet.abilityModifier(ability) + proficiency, sheet.savingThrowBonus(ability))
            }
        }
    }

    @Test
    fun skillsComeFromChosenClassAndBackgroundAndRoundNegativeModifiersDown() {
        val sheet = characterInput(ClassBasis.FIGHTER).copy(charisma = 9).build(hero(ClassBasis.FIGHTER))
        assertEquals(ActorId("player"), sheet.hero)
        assertEquals(3, sheet.skills().bonus(Skill.PERCEPTION))
        assertEquals(5, sheet.skills().bonus(Skill.ATHLETICS))
        assertEquals(1, sheet.skills().bonus(Skill.INTIMIDATION))
        assertEquals(-1, sheet.skills().bonus(Skill.DECEPTION))
        assertEquals(5, sheet.skills().bonus(Skill.INTIMIDATION, CheckAbility.STR))
        assertEquals(18, sheet.armorClass.value)
    }

    @Test
    fun rogueExpertiseCanUseABackgroundSkillButNeverAnUntrainedSkill() {
        val input = characterInput(
            ClassBasis.ROGUE,
        ).copy(background = CharacterSheetBackground.SAGE, expertise = listOf(Skill.ARCANA, Skill.PERCEPTION))
        val sheet = input.build(hero(ClassBasis.ROGUE))
        assertEquals(4, sheet.skills().bonus(Skill.ARCANA))
        assertEquals(5, sheet.skills().bonus(Skill.PERCEPTION))
        assertThrows(IllegalArgumentException::class.java) {
            input.copy(expertise = listOf(Skill.ARCANA, Skill.ANIMAL_HANDLING)).build(hero(ClassBasis.ROGUE))
        }
        assertThrows(IllegalArgumentException::class.java) { input.copy(expertise = emptyList()).build(hero(ClassBasis.ROGUE)) }
    }

    @Test
    fun repeatedSkillSourcesNeverStackProficiency() {
        val input = characterInput(ClassBasis.FIGHTER).copy(classSkills = listOf(Skill.ATHLETICS, Skill.INTIMIDATION))
        val sheet = input.build(hero(ClassBasis.FIGHTER))
        assertEquals(5, sheet.skills().bonus(Skill.ATHLETICS))
        assertEquals(1, sheet.skills().bonus(Skill.INTIMIDATION))
        assertEquals(setOf(Skill.ATHLETICS, Skill.INTIMIDATION), sheet.proficientSkills)
    }

    @Test
    fun theFourBackgroundsGrantTheirFixedSkills() {
        val grants = listOf("INSIGHT RELIGION", "SLEIGHT_OF_HAND STEALTH", "ARCANA HISTORY", "ATHLETICS INTIMIDATION")
        CharacterSheetBackground.entries.forEachIndexed { index, background ->
            assertEquals(grants[index].split(" ").toSet(), background.skills.map { it.name }.toSet())
        }
    }
}

internal class CharacterSheetOrderTest {
    @Test
    fun clericAndDruidOrdersApplyOnlyTheirActualIntelligenceChecks() {
        val cleric = characterInput(
            ClassBasis.CLERIC,
        ).copy(order = CharacterSheetOrder.THAUMATURGE, wisdom = 18).build(hero(ClassBasis.CLERIC))
        assertEquals(4, cleric.skills().bonus(Skill.ARCANA))
        assertEquals(3, cleric.skills().bonus(Skill.ARCANA, CheckAbility.STR))
        val druid = characterInput(ClassBasis.DRUID).copy(order = CharacterSheetOrder.MAGICIAN, wisdom = 8).build(hero(ClassBasis.DRUID))
        assertEquals(1, druid.skills().bonus(Skill.ARCANA))
        assertEquals(0, druid.skills().bonus(Skill.RELIGION))
        assertEquals(3, druid.skills().bonus(Skill.NATURE))
    }

    @Test
    fun armorTrainingAndWeaponTrainingRespectClassAndOrder() {
        val cleric = characterInput(ClassBasis.CLERIC).build(hero(ClassBasis.CLERIC))
        val druid = characterInput(ClassBasis.DRUID).build(hero(ClassBasis.DRUID))
        assertTrue(HeroArmorCategory.HEAVY in cleric.armorTraining)
        assertTrue(HeroArmorCategory.MEDIUM in druid.armorTraining)
        assertTrue(cleric.weaponTraining.proficient(false, false, false))
        val monk = characterInput(ClassBasis.MONK).build(hero(ClassBasis.MONK)).weaponTraining
        val rogue = characterInput(ClassBasis.ROGUE).build(hero(ClassBasis.ROGUE)).weaponTraining
        assertTrue(monk.proficient(true, false, false))
        assertTrue(monk.proficient(false, true, false))
        assertFalse(monk.proficient(false, false, true))
        assertTrue(rogue.proficient(false, false, true))
        assertFalse(rogue.proficient(false, false, false))
    }

    @Test
    fun defensiveFormulaMustBelongToTheSelectedClass() {
        val fighter = characterInput(ClassBasis.FIGHTER)
        assertThrows(IllegalArgumentException::class.java) {
            fighter.copy(armor = null, defense = CharacterSheetDefense.BARBARIAN).build(hero(ClassBasis.FIGHTER))
        }
        assertThrows(IllegalArgumentException::class.java) {
            fighter.copy(order = CharacterSheetOrder.WARDEN).build(hero(ClassBasis.FIGHTER))
        }
        assertThrows(IllegalArgumentException::class.java) {
            characterInput(ClassBasis.CLERIC).copy(order = CharacterSheetOrder.NONE).build(hero(ClassBasis.CLERIC))
        }
        val barbarian = characterInput(
            ClassBasis.BARBARIAN,
        ).copy(armor = null, defense = CharacterSheetDefense.BARBARIAN).build(hero(ClassBasis.BARBARIAN))
        assertEquals(16, barbarian.armorClass.value)
    }

    @Test
    fun actorStatePreservesExplicitCurrentHpAndRejectsOverMaximum() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        assertEquals(3, sheet.actorState(HitPoints(3)).hp.value)
        assertEquals(0, sheet.actorState(HitPoints(0)).hp.value)
        assertEquals(12, sheet.actorState(HitPoints(3)).maxHp.value)
        assertThrows(IllegalArgumentException::class.java) { sheet.actorState(HitPoints(13)) }
    }
}

internal fun hero(basis: ClassBasis) = TrialHero("player", "Chosen hero", basis, "Any setting")

internal fun characterInput(basis: ClassBasis): CharacterSheetInput {
    val choices = mapOf(
        ClassBasis.BARBARIAN to listOf(Skill.PERCEPTION, Skill.SURVIVAL),
        ClassBasis.BARD to listOf(Skill.ARCANA, Skill.HISTORY, Skill.PERCEPTION),
        ClassBasis.CLERIC to listOf(Skill.MEDICINE, Skill.PERSUASION),
        ClassBasis.DRUID to listOf(Skill.NATURE, Skill.SURVIVAL),
        ClassBasis.FIGHTER to listOf(Skill.PERCEPTION, Skill.SURVIVAL),
        ClassBasis.MONK to listOf(Skill.ACROBATICS, Skill.STEALTH),
        ClassBasis.PALADIN to listOf(Skill.MEDICINE, Skill.PERSUASION),
        ClassBasis.RANGER to listOf(Skill.NATURE, Skill.SURVIVAL, Skill.PERCEPTION),
        ClassBasis.ROGUE to listOf(Skill.ACROBATICS, Skill.PERCEPTION, Skill.INVESTIGATION, Skill.PERSUASION),
        ClassBasis.SORCERER to listOf(Skill.ARCANA, Skill.DECEPTION),
        ClassBasis.WARLOCK to listOf(Skill.ARCANA, Skill.DECEPTION),
        ClassBasis.WIZARD to listOf(Skill.ARCANA, Skill.HISTORY),
    ).getValue(basis)
    val order = when (basis) {
        ClassBasis.CLERIC -> CharacterSheetOrder.PROTECTOR
        ClassBasis.DRUID -> CharacterSheetOrder.WARDEN
        else -> CharacterSheetOrder.NONE
    }
    return CharacterSheetInput(
        16, 14, 14, 10, 12, 8, choices, CharacterSheetBackground.SOLDIER,
        if (basis == ClassBasis.ROGUE) listOf(Skill.PERCEPTION, Skill.INVESTIGATION) else emptyList(),
        HeroArmor.CHAIN_MAIL, true, CharacterSheetDefense.STANDARD, order,
    )
}
