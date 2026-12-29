package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ChampionFeatureTest : CombatFixture() {
    private val input = characterInput(ClassBasis.FIGHTER).copy(armor = null, shield = false)
    private val identity = hero(ClassBasis.FIGHTER)

    private fun sheet(third: Boolean, premise: String = "Unfamiliar world"): CharacterSheet {
        val first = input.build(identity.copy(skin = premise))
        val increase = LevelGain(null, LevelGain.fixedGain(first))
        val gain = if (third) increase.copy(third = ThirdLevelGain(null, LevelGain.fixedGain(first), HeroSubclass.CHAMPION)) else increase
        return input.build(identity.copy(skin = premise), HeroArmorTable.load(catalog), gain = gain)
    }

    @Test
    fun `only the third level champion sheet grants combat capability`() {
        for (basis in ClassBasis.entries) {
            val first = growthSheet(basis)
            val second = growthSheet(basis, LevelGain(null, LevelGain.fixedGain(first)))
            assertFalse(first.champion || second.champion)
            assertFalse(ActorRuntimeState.fresh(second).toCombatant(second).champion)
        }
        val champion = sheet(true)
        assertTrue(champion.champion)
        assertTrue(ActorRuntimeState.fresh(champion).toCombatant(champion).champion)
    }

    @Test
    fun `only Strength Athletics receives the saved sheet advantage in renamed worlds`() {
        for (world in listOf("A smith in a quiet valley", "Orbital salvage technician")) {
            val champion = sheet(true, world)
            val faces = ArrayDeque(listOf(2, 19))
            val athlete = champion.rollCheck(Skill.ATHLETICS, CheckAbility.STR, 15, DicePort { faces.removeFirst() }, catalog)
            assertEquals(listOf(2, 19), athlete.dice)
            assertEquals(19, athlete.roll)
            for ((skill, ability) in listOf(Skill.ATHLETICS to CheckAbility.DEX, Skill.ACROBATICS to CheckAbility.STR)) {
                val ordinary = champion.rollCheck(skill, ability, 15, DicePort { 8 }, catalog)
                assertEquals(listOf(8), ordinary.dice)
            }
        }
        assertEquals(listOf(8), sheet(false).rollCheck(Skill.ATHLETICS, CheckAbility.STR, 15, DicePort { 8 }, catalog).dice)
    }
}
