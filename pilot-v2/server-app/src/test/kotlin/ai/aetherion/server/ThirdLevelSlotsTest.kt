package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class ThirdLevelSlotsTest {
    @Test
    fun allTwelveClassesMatchTheSrdThirdLevelTables() {
        val full = setOf(ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD)
        val half = setOf(ClassBasis.PALADIN, ClassBasis.RANGER)
        ClassBasis.entries.forEach { basis ->
            val expected = when (basis) {
                in full -> listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 2, 0))
                in half -> listOf(RuntimeSlot(1, 0, 3, 0))
                ClassBasis.WARLOCK -> listOf(RuntimeSlot(2, 0, 2, 2))
                else -> emptyList()
            }
            assertEquals(expected, CharacterLevelSlots.forLevel(basis, 3), basis.name)
        }
        assertThrows(IllegalArgumentException::class.java) { CharacterLevelSlots.forLevel(ClassBasis.WIZARD, 5) }
    }

    @Test
    fun fourthLevelMatchesEveryClassTableAndPreservesExpenditurePerCircle() {
        val full = setOf(ClassBasis.BARD, ClassBasis.CLERIC, ClassBasis.DRUID, ClassBasis.SORCERER, ClassBasis.WIZARD)
        val half = setOf(ClassBasis.PALADIN, ClassBasis.RANGER)
        for (basis in ClassBasis.entries) {
            val expected = when (basis) {
                in full -> listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 3, 0))
                in half -> listOf(RuntimeSlot(1, 0, 3, 0))
                ClassBasis.WARLOCK -> listOf(RuntimeSlot(2, 0, 2, 2))
                else -> emptyList()
            }
            assertEquals(expected, CharacterLevelSlots.forLevel(basis, 4), basis.name)
            checkFourthExpenditure(basis, expected)
        }
    }

    private fun checkFourthExpenditure(basis: ClassBasis, expected: List<RuntimeSlot>) {
        val first = growthSheet(basis)
        val secondGain = LevelGain(null, LevelGain.fixedGain(first))
        val second = growthSheet(basis, secondGain)
        val thirdGain = ThirdLevelGain.award(
            second,
            HeroSubclass.forClass(basis),
            false,
            DicePort { error("Fixed award must not roll") },
        )
        val third = growthSheet(basis, secondGain.copy(third = thirdGain))
        val fresh = ActorRuntimeState.fresh(third)
        val firstMaximum = fresh.slots.firstOrNull()?.maximum ?: 0
        val secondMaximum = fresh.slots.getOrNull(1)?.maximum ?: 0
        for (firstUsed in 0..firstMaximum) {
            for (secondUsed in 0..secondMaximum) {
                checkFourthSpent(third, fresh, expected, firstUsed, secondUsed)
            }
        }
    }

    private fun checkFourthSpent(
        third: CharacterSheet,
        fresh: ActorRuntimeState,
        expected: List<RuntimeSlot>,
        firstUsed: Int,
        secondUsed: Int,
    ) {
        val before = fresh.copy(
            slots = fresh.slots.mapIndexed { index, slot ->
                slot.copy(used = if (index == 0) firstUsed else secondUsed)
            },
        )
        val advanced = CharacterLevelSlots.advance(third, before)
        assertEquals(expected, advanced.map { it.copy(used = 0) }, third.basis.name)
        assertEquals(before.slots.map { it.used }, advanced.map { it.used }, third.basis.name)
        assertEquals(before, trialJson.readValue(trialJson.writeValueAsString(before), ActorRuntimeState::class.java))
    }

    @Test
    fun advancementPreservesEveryPossibleSpentCountAndNeverRefreshesPactSlots() {
        ClassBasis.entries.forEach { basis ->
            val first = growthSheet(basis)
            val second = growthSheet(basis, LevelGain(null, LevelGain.fixedGain(first)))
            val fresh = ActorRuntimeState.fresh(second)
            val maximum = fresh.slots.firstOrNull()?.maximum ?: 0
            (0..maximum).forEach { used ->
                checkSpent(second, fresh, used)
            }
        }
    }

    private fun checkSpent(sheet: CharacterSheet, fresh: ActorRuntimeState, used: Int) {
        val before = fresh.copy(slots = fresh.slots.map { it.copy(used = used) })
        val advanced = CharacterLevelSlots.advance(sheet, before)
        assertEquals(CharacterLevelSlots.forLevel(sheet.basis, 3), advanced.map { it.copy(used = 0) })
        assertEquals(used, advanced.sumOf { it.used }, "${sheet.basis} spent=$used")
        if (sheet.basis == ClassBasis.WARLOCK) assertEquals(RuntimeSlot(2, used, 2, 2), advanced.single())
        if (advanced.size == 2) assertEquals(0, advanced.single { it.circle == 2 }.used)
        assertEquals(before, trialJson.readValue(trialJson.writeValueAsString(before), ActorRuntimeState::class.java))
    }

    @Test
    fun runtimeBoundaryAcceptsWholeProfilesAndRejectsMixedPactOrMissingOrdinaryPools() {
        val state = ActorRuntimeState.fresh(growthSheet(ClassBasis.WIZARD))
        ClassBasis.entries.forEach { basis ->
            val slots = CharacterLevelSlots.forLevel(basis, 3).map { it.copy(used = it.maximum) }
            val advanced = state.copy(slots = slots, availableHitDice = listOf(6, 6, 6))
            assertEquals(advanced, trialJson.readValue(trialJson.writeValueAsString(advanced), ActorRuntimeState::class.java))
        }
        val invalid = listOf(
            listOf(RuntimeSlot(2, 0, 2, 0)),
            listOf(RuntimeSlot(1, 0, 4, 0)),
            listOf(RuntimeSlot(1, 0, 4, 0), RuntimeSlot(2, 0, 2, 2)),
            listOf(RuntimeSlot(1, 0, 2, 2), RuntimeSlot(2, 0, 2, 2)),
            listOf(RuntimeSlot(2, 0, 3, 3)),
        )
        invalid.forEach { slots -> assertThrows(IllegalArgumentException::class.java) { state.copy(slots = slots) } }
    }
}
