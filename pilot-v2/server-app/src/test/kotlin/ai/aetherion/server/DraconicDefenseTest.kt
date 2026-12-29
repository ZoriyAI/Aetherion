package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Проверяет буквальные КД по SRD независимо от расчёта прироста и после сохранения актёра. */
internal class DraconicDefenseTest : CombatFixture() {
    @Test
    fun negativeCharismaPreservesTheOrdinaryUnarmoredDefense() {
        verifyAdvancement(charisma = 8, expectedBonus = 0, expectedArmorClass = 12)
    }

    @Test
    fun positiveCharismaUsesTheBetterDraconicDefense() {
        verifyAdvancement(charisma = 16, expectedBonus = 3, expectedArmorClass = 15)
    }

    /** Один путь проверяет предварительный расчёт, повышение, новый лист и точное восстановление. */
    private fun verifyAdvancement(charisma: Int, expectedBonus: Int, expectedArmorClass: Int) {
        val input = characterInput(ClassBasis.SORCERER).copy(armor = null, shield = false, charisma = charisma)
        val identity = hero(ClassBasis.SORCERER)
        val armorTable = HeroArmorTable.load(catalog)
        val first = input.build(identity, armorTable)
        val noRoll = DicePort { error("Fixed advancement must not roll") }
        val firstGain = LevelGain.award(first, false, noRoll)
        val second = input.build(identity, armorTable, gain = firstGain)
        val before = ActorRuntimeState.fresh(second)
        val thirdGain = ThirdLevelGain.award(second, HeroSubclass.DRACONIC, false, noRoll)

        assertEquals(12, second.armorClass.value)
        assertEquals(expectedBonus, second.draconicDefense(HeroSubclass.DRACONIC))
        assertEquals(expectedBonus, thirdGain.defenseChange(second))
        val after = thirdGain.apply(second, before)
        val third = input.build(identity, armorTable, gain = firstGain.copy(third = thirdGain))
        assertEquals(expectedArmorClass, after.armorClass)
        assertEquals(expectedArmorClass, third.armorClass.value)
        val reopened = trialJson.readValue(trialJson.writeValueAsString(after), ActorRuntimeState::class.java)
        assertEquals(after, reopened)
        assertEquals(expectedArmorClass, reopened.toCombatant(third).ac.value)
    }
}
