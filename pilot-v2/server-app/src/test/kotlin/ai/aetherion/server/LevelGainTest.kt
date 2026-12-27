package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LevelGainTest {
    @Test
    fun fixedChoiceUsesEveryClassTableAndNeverRolls() {
        val fixed = listOf(9, 7, 7, 7, 8, 7, 8, 8, 7, 6, 7, 6)
        ClassBasis.entries.forEachIndexed { index, basis ->
            val sheet = growthSheet(basis)
            val result = LevelGain.award(sheet, false, DicePort { error("Fixed choice must not roll") })
            assertNull(result.face)
            assertEquals(fixed[index], result.gain, basis.name)
            assertEquals(fixed[index], LevelGain.fixedGain(sheet))
            val advanced = growthSheet(basis, result)
            result.validate(advanced)
            assertEquals(2, advanced.level.value)
            assertEquals(2, advanced.proficiencyBonus)
            assertEquals(sheet.maximumHp.value + result.gain, advanced.maximumHp.value)
        }
    }

    @Test
    fun everyFaceUsesExactlyOneCorrectClassDieAndConstitutionModifier() {
        ClassBasis.entries.forEach { basis ->
            val sheet = growthSheet(basis)
            (1..sheet.hitDie.value).forEach { face ->
                val calls = mutableListOf<Int>()
                val result = LevelGain.award(
                    sheet,
                    true,
                    DicePort {
                        calls.add(it.value)
                        face
                    },
                )
                assertEquals(listOf(sheet.hitDie.value), calls)
                assertEquals(face, result.face)
                assertEquals(face + 2, result.gain)
                result.validate(growthSheet(basis, result))
            }
        }
    }

    @Test
    fun constitutionBoundsAndMinimumOneApplyToRolledAndFixedGains() {
        ClassBasis.entries.forEach { basis ->
            val frail = growthSheet(basis, constitution = 1)
            val hardy = growthSheet(basis, constitution = 20)
            assertEquals(1, LevelGain.award(frail, true, DicePort { 1 }).gain)
            assertEquals(maxOf(1, frail.hitDie.value / 2 - 4), LevelGain.fixedGain(frail))
            assertEquals(hardy.hitDie.value + 5, LevelGain.award(hardy, true, DicePort { it.value }).gain)
        }
    }

    @Test
    fun invalidDiceAndForgedRecordedGainAreRejected() {
        ClassBasis.entries.forEach { basis ->
            val sheet = growthSheet(basis)
            listOf(0, -1, sheet.hitDie.value + 1, Int.MAX_VALUE).forEach { invalid ->
                assertThrows(IllegalArgumentException::class.java) { LevelGain.award(sheet, true, DicePort { invalid }) }
            }
            assertThrows(IllegalArgumentException::class.java) { LevelGain(null, LevelGain.fixedGain(sheet) + 1).validate(sheet) }
            assertThrows(IllegalArgumentException::class.java) { LevelGain(1, 2).validate(sheet) }
            assertThrows(IllegalArgumentException::class.java) { growthSheet(basis, LevelGain(null, 99)) }
        }
        assertThrows(IllegalArgumentException::class.java) { LevelGain(0, 1) }
        assertThrows(IllegalArgumentException::class.java) { LevelGain(null, 0) }
    }

    @Test
    fun secondLevelCannotEarnOrApplyAnotherFirstAdvancement() {
        val sheet = growthSheet(ClassBasis.FIGHTER)
        val gain = LevelGain.award(sheet, false, DicePort { error("Unexpected roll") })
        val advanced = growthSheet(ClassBasis.FIGHTER, gain)
        assertThrows(IllegalArgumentException::class.java) { LevelGain.award(advanced, true, DicePort { error("Unexpected roll") }) }
        assertThrows(IllegalArgumentException::class.java) { gain.apply(advanced, ActorRuntimeState.fresh(advanced)) }
    }
}
