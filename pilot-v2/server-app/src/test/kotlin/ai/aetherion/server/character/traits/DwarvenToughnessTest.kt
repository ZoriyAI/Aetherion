package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class DwarvenToughnessTest {
    @Test
    fun toughnessIsAppliedOncePerLevelForEveryClassAndEveryMode() {
        for (basis in ClassBasis.entries) {
            val normal = growthSheet(basis)
            val dwarf = growthSheet(basis, species = HeroSpecies.DWARF)
            assertEquals(normal.maximumHp.value + 1, dwarf.maximumHp.value)
            for (roll in listOf(false, true)) {
                val dice = DicePort { 1 }
                val original = LevelGain.award(normal, roll, dice)
                val gain = LevelGain.award(dwarf, roll, dice)
                assertEquals(original.gain + 1, gain.gain)
                val rebuilt = growthSheet(basis, gain, species = HeroSpecies.DWARF)
                assertEquals(growthSheet(basis, original).maximumHp.value + 2, rebuilt.maximumHp.value)
                assertThrows(IllegalArgumentException::class.java) { original.validate(dwarf) }
                assertThrows(IllegalArgumentException::class.java) { gain.validate(normal) }
            }
        }
    }

    @Test
    fun minimumDieGainAndToughnessAreIndependent() {
        val hero = growthSheet(ClassBasis.WIZARD, constitution = 6, species = HeroSpecies.DWARF)
        assertEquals(2, LevelGain.award(hero, true, DicePort { 1 }).gain)
    }
}
