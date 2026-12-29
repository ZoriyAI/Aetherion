package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Literal SRD expectations stay independent of LevelHitPoints and the numeric formula helpers. */
internal class LevelHitPointsOwnershipTest {
    @Test
    fun `fighter d10 with Constitution twelve earns seven fixed HP and rejects eight`() {
        val first = growthSheet(ClassBasis.FIGHTER, constitution = 12)
        assertEquals(11, first.maximumHp.value)
        assertEquals(7, LevelGain.fixedGain(first))
        val award = LevelGain.award(first, false, DicePort { error("Fixed HP must not roll") })
        assertEquals(LevelGain(null, 7), award)
        assertEquals(18, growthSheet(ClassBasis.FIGHTER, award, constitution = 12).maximumHp.value)
        rejectCorruption(ClassBasis.FIGHTER, 12, null, LevelGain(null, 8))
    }

    @Test
    fun `fighter d10 with Constitution twelve records face two for three HP and rejects four`() {
        val first = growthSheet(ClassBasis.FIGHTER, constitution = 12)
        val dice = mutableListOf<Int>()
        val award = LevelGain.award(
            first,
            true,
            DicePort { die ->
                dice.add(die.value)
                2
            },
        )
        assertEquals(listOf(10), dice)
        assertEquals(LevelGain(2, 3), award)
        assertEquals(14, growthSheet(ClassBasis.FIGHTER, award, constitution = 12).maximumHp.value)
        rejectCorruption(ClassBasis.FIGHTER, 12, null, LevelGain(2, 4))
    }

    @Test
    fun `dwarf cleric d8 with Constitution twelve earns seven fixed HP and rejects six or eight`() {
        val first = growthSheet(ClassBasis.CLERIC, constitution = 12, species = HeroSpecies.DWARF)
        assertEquals(10, first.maximumHp.value)
        assertEquals(7, LevelGain.fixedGain(first))
        val award = LevelGain.award(first, false, DicePort { error("Fixed HP must not roll") })
        assertEquals(LevelGain(null, 7), award)
        assertEquals(17, growthSheet(ClassBasis.CLERIC, award, constitution = 12, species = HeroSpecies.DWARF).maximumHp.value)
        listOf(6, 8).forEach { invalid ->
            rejectCorruption(ClassBasis.CLERIC, 12, HeroSpecies.DWARF, LevelGain(null, invalid))
        }
    }

    @Test
    fun `dwarf wizard d6 with Constitution one receives minimum one then Toughness and rejects one or three`() {
        // CharacterSheet permits scores 1–20. This exercises its numeric owner, independently of mobile creation choices.
        val first = growthSheet(ClassBasis.WIZARD, constitution = 1, species = HeroSpecies.DWARF)
        assertEquals(2, first.maximumHp.value)
        val dice = mutableListOf<Int>()
        val award = LevelGain.award(
            first,
            true,
            DicePort { die ->
                dice.add(die.value)
                1
            },
        )
        assertEquals(listOf(6), dice)
        assertEquals(LevelGain(1, 2), award)
        assertEquals(4, growthSheet(ClassBasis.WIZARD, award, constitution = 1, species = HeroSpecies.DWARF).maximumHp.value)
        listOf(1, 3).forEach { invalid ->
            rejectCorruption(ClassBasis.WIZARD, 1, HeroSpecies.DWARF, LevelGain(1, invalid))
        }
    }

    private fun rejectCorruption(basis: ClassBasis, constitution: Int, species: HeroSpecies?, forged: LevelGain) {
        val first = growthSheet(basis, constitution = constitution, species = species)
        assertThrows(IllegalArgumentException::class.java) { forged.validate(first) }
        assertThrows(IllegalArgumentException::class.java) { growthSheet(basis, forged, constitution, species) }
        assertThrows(IllegalArgumentException::class.java) { forged.apply(first, ActorRuntimeState.fresh(first)) }
    }
}
