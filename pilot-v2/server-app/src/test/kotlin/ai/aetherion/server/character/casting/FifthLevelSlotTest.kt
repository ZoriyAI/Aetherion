package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Independent SRD 5.2.1 class-table expectations; no production table is reused for expected values. */
internal class FifthLevelSlotTest {
    @Test
    fun everyFifthLevelTraditionOwnsExactlyItsPublishedSlotsAndRecovery() {
        val full = setOf(ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD)
        val half = setOf(ClassBasis.PALADIN, ClassBasis.RANGER)
        for (basis in ClassBasis.entries) {
            val expected = when (basis) {
                in full -> listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 3, 0), RuntimeSlot(3, 0, 2, 0))
                in half -> listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 2, 0))
                ClassBasis.WARLOCK -> listOf(RuntimeSlot(3, 0, 2, 2))
                else -> emptyList()
            }
            assertEquals(expected, CharacterLevelSlots.forLevel(basis, 5), basis.name)
        }
    }

    @Test
    fun growingCapacityAndPactCircleNeverRestoreAlreadySpentSlots() {
        val fixed = DicePort { error("Fixed progression does not roll") }
        for (basis in ClassBasis.entries) {
            val third = thirdMagicGain(basis)
            val award = FourthLevelGain.award(growthSheet(basis, third), listOf(CheckAbility.STR, CheckAbility.STR), false, fixed)
            val sheet = growthSheet(basis, third.copy(fourth = award))
            val fresh = ActorRuntimeState.fresh(sheet)
            val spent = fresh.copy(slots = fresh.slots.map { it.copy(used = it.maximum) })
            val after = CharacterLevelSlots.advance(sheet, spent)
            val expected = when (basis) {
                ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD -> listOf(4, 3, 0)
                ClassBasis.PALADIN, ClassBasis.RANGER -> listOf(3, 0)
                ClassBasis.WARLOCK -> listOf(2)
                else -> emptyList()
            }
            assertEquals(expected, after.map { it.used }, basis.name)
        }
    }
}
