package ai.aetherion.server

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
        assertThrows(IllegalArgumentException::class.java) { CharacterLevelSlots.forLevel(ClassBasis.WIZARD, 4) }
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
