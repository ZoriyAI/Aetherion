package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CharacterSheetCheckTest : CombatFixture() {
    @Test
    fun theRealEngineUsesTheHerosProficiencyAndASingleD20() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        val result = sheet.rollCheck(Skill.PERCEPTION, CheckAbility.WIS, 15, faces(12), catalog)
        assertEquals(CharacterCheckResult(12, 15, true, listOf(12)), result)
        assertEquals(12, sheet.maximumHp.value)
        assertEquals(18, sheet.armorClass.value)
    }

    @Test
    fun armoredStealthAndUntrainedStrengthUseBothActualDiceAndTheLowerFace() {
        val fighter = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        val stealth = fighter.rollCheck(Skill.STEALTH, CheckAbility.DEX, 15, faces(19, 4), catalog)
        assertEquals(CharacterCheckResult(4, 6, false, listOf(19, 4)), stealth)
        val wizard = characterInput(ClassBasis.WIZARD).build(hero(ClassBasis.WIZARD))
        val athletics = wizard.rollCheck(Skill.ATHLETICS, CheckAbility.STR, 15, faces(3, 20), catalog)
        assertEquals(CharacterCheckResult(3, 8, false, listOf(3, 20)), athletics)
        val acrobatics = wizard.rollCheck(Skill.ACROBATICS, CheckAbility.DEX, 10, faces(14, 5), catalog)
        assertEquals(listOf(14, 5), acrobatics.dice)
    }

    @Test
    fun negativeDexterityAndNoArmorDoNotCreateDisadvantage() {
        val sheet = characterInput(ClassBasis.FIGHTER).copy(armor = null, dexterity = 9).build(hero(ClassBasis.FIGHTER))
        val result = sheet.rollCheck(Skill.STEALTH, CheckAbility.DEX, 10, faces(10), catalog)
        assertEquals(CharacterCheckResult(10, 9, false, listOf(10)), result)
    }

    @Test
    fun naturalTwentyCanFailAndNaturalOneCanSucceedAnOrdinaryCheck() {
        val sheet = characterInput(ClassBasis.FIGHTER).copy(strength = 20, armor = HeroArmor.LEATHER).build(hero(ClassBasis.FIGHTER))
        val failed = sheet.rollCheck(Skill.DECEPTION, CheckAbility.CHA, 30, faces(20), catalog)
        assertFalse(failed.success)
        assertEquals(19, failed.total)
        val succeeded = sheet.rollCheck(Skill.ATHLETICS, CheckAbility.STR, 5, faces(1), catalog)
        assertTrue(succeeded.success)
        assertEquals(8, succeeded.total)
    }

    @Test
    fun boundariesAreCheckedBeforeAnyDiceAndAllValidDcsUseTheEngine() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        val never = DicePort { error("Invalid DC must not sample dice") }
        listOf(Int.MIN_VALUE, -1, 0, 4, 31, Int.MAX_VALUE).forEach { dc ->
            assertThrows(IllegalArgumentException::class.java) { sheet.rollCheck(Skill.PERCEPTION, CheckAbility.WIS, dc, never, catalog) }
        }
        (5..30).forEach { dc ->
            val check = sheet.rollCheck(Skill.PERCEPTION, CheckAbility.WIS, dc, faces(12), catalog)
            assertEquals(15 >= dc, check.success)
        }
    }

    @Test
    fun theEngineValidatesFacesInsteadOfAcceptingClientResults() {
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        listOf(0, 21).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) {
                sheet.rollCheck(Skill.PERCEPTION, CheckAbility.WIS, 10, faces(invalid), catalog)
            }
        }
    }

    private fun faces(vararg faces: Int): DicePort {
        val remaining = ArrayDeque(faces.toList())
        return DicePort { die ->
            assertEquals(20, die.value)
            remaining.removeFirst()
        }
    }
}
