package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class HeroArmorTest {
    private val trained = HeroArmorCategory.entries.toSet()
    private val table = HeroArmorTable.load(armorTestCatalog())

    @Test
    fun everySrdArmorAndShieldHasItsBookValue() {
        val expected = listOf(15, 15, 16, 14, 15, 16, 16, 17, 14, 16, 17, 18)
        assertEquals(13, HeroArmor.entries.size)
        val body = HeroArmor.entries.filter { it != HeroArmor.SHIELD }
        assertEquals(expected, body.map { resolve(it, 18).armorClass.value })
        assertEquals(expected.map { it + 2 }, body.map { resolve(it, 18, true).armorClass.value })
        assertEquals(14, resolve(null, 18).armorClass.value)
        assertEquals(16, resolve(null, 18, true).armorClass.value)
    }

    @Test
    fun mediumArmorCapsPositiveDexterityButRetainsNegativeModifiers() {
        val medium = HeroArmor.entries.filter { it.category == HeroArmorCategory.MEDIUM }
        assertEquals(listOf(11, 12, 13, 13, 14), medium.map { resolve(it, 9).armorClass.value })
        assertEquals(listOf(14, 15, 16, 16, 17), medium.map { resolve(it, 20).armorClass.value })
        assertEquals(10, resolve(HeroArmor.LEATHER, 9).armorClass.value)
        assertEquals(18, resolve(HeroArmor.PLATE, 1).armorClass.value)
        assertEquals(5, resolve(null, 1).armorClass.value)
    }

    @Test
    fun insufficientStrengthReducesSpeedInsteadOfRejectingArmor() {
        assertEquals(10, resolve(HeroArmor.CHAIN_MAIL, 14, strength = 12).speedReduction.value)
        assertEquals(0, resolve(HeroArmor.CHAIN_MAIL, 14, strength = 13).speedReduction.value)
        assertEquals(10, resolve(HeroArmor.SPLINT, 14, strength = 14).speedReduction.value)
        assertEquals(0, resolve(HeroArmor.PLATE, 14, strength = 15).speedReduction.value)
        assertEquals(0, resolve(HeroArmor.RING_MAIL, 14, strength = 1).speedReduction.value)
    }

    @Test
    fun untrainedArmorAndShieldHaveDifferentConsequences() {
        val armor = HeroArmorRules.resolve(scores(14), HeroArmor.PLATE, true, emptySet(), CharacterSheetDefense.STANDARD, table)
        assertEquals(18, armor.armorClass.value)
        assertFalse(armor.canCastSpells)
        assertTrue(armor.disadvantage(CheckAbility.STR))
        assertTrue(armor.disadvantage(CheckAbility.DEX))
        assertFalse(armor.disadvantage(CheckAbility.WIS))
        val shield = HeroArmorRules.resolve(scores(14), null, true, emptySet(), CharacterSheetDefense.STANDARD, table)
        assertEquals(12, shield.armorClass.value)
        assertTrue(shield.canCastSpells)
        assertFalse(shield.disadvantage(CheckAbility.STR))
    }

    @Test
    fun armorStealthDisadvantageAppliesOnlyToDexterityStealth() {
        val affected =
            setOf(
                HeroArmor.PADDED,
                HeroArmor.SCALE_MAIL,
                HeroArmor.HALF_PLATE,
                HeroArmor.RING_MAIL,
                HeroArmor.CHAIN_MAIL,
                HeroArmor.SPLINT,
                HeroArmor.PLATE,
            )
        HeroArmor.entries.filter { it != HeroArmor.SHIELD }.forEach { armor ->
            val profile = resolve(armor, 14)
            assertEquals(armor in affected, profile.disadvantage(CheckAbility.DEX, Skill.STEALTH))
            assertFalse(profile.disadvantage(CheckAbility.DEX, Skill.ACROBATICS))
            assertFalse(profile.disadvantage(CheckAbility.INT, Skill.STEALTH))
        }
    }

    @Test
    fun unarmoredFormulasAreAlternativesAndRespectShieldRestrictions() {
        val barbarian = HeroArmorRules.resolve(scores(14), null, true, trained, CharacterSheetDefense.BARBARIAN, table)
        val monk = HeroArmorRules.resolve(scores(14), null, false, trained, CharacterSheetDefense.MONK, table)
        assertEquals(17, barbarian.armorClass.value)
        assertEquals(16, monk.armorClass.value)
        assertThrows(IllegalArgumentException::class.java) {
            HeroArmorRules.resolve(scores(14), null, true, trained, CharacterSheetDefense.MONK, table)
        }
        assertThrows(IllegalArgumentException::class.java) {
            HeroArmorRules.resolve(scores(14), HeroArmor.LEATHER, false, trained, CharacterSheetDefense.BARBARIAN, table)
        }
        assertThrows(IllegalArgumentException::class.java) { resolve(HeroArmor.SHIELD, 14) }
    }

    private fun resolve(armor: HeroArmor?, dexterity: Int, shield: Boolean = false, strength: Int = 16): HeroArmorProfile =
        HeroArmorRules.resolve(scores(dexterity, strength), armor, shield, trained, CharacterSheetDefense.STANDARD, table)

    private fun scores(dexterity: Int, strength: Int = 16) = AbilityScores(
        AbilityScore(strength),
        AbilityScore(dexterity),
        AbilityScore(16),
        AbilityScore(10),
        AbilityScore(18),
        AbilityScore(8),
    )
}
