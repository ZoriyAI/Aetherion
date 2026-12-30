package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/**
 * Independent D&D 2024 Gaining a Level expectations. Levels above five exercise arithmetic only;
 * the campaign's transition authority remains limited to its existing supported levels.
 */
internal class LevelHitPointsImprovementTest {
    private val noDice = DicePort { error("Fixed HP must not consume randomness") }
    private val constitution = ScoreImprovement(listOf(CheckAbility.CON, CheckAbility.CON))

    @Test
    fun repeatedConstitutionImprovementUsesImmediatelyPriorScoresAndActualAttainedLevel() {
        val sheet = growthSheet(ClassBasis.FIGHTER, constitution = 13)
        val first = constitution.apply(sheet.scores)
        assertEquals(15, first.constitution.value)
        assertEquals(11, LevelHitPoints.withImprovement(sheet, null, sheet.scores, constitution, CharacterLevel(4)))
        assertEquals(16, LevelHitPoints.withImprovement(sheet, null, first, constitution, CharacterLevel(8)))
        assertEquals(17, constitution.apply(first).constitution.value)
        assertEquals(sheet.scores, sheet.initialScores)
        assertEquals(13, sheet.scores.constitution.value)
    }

    @Test
    fun publishedLevelEightExampleAddsEightAfterNormalLevelHpForSeventeenToEighteen() {
        val sheet = growthSheet(ClassBasis.FIGHTER, constitution = 17)
        val oneConstitution = ScoreImprovement(listOf(CheckAbility.STR, CheckAbility.CON))
        assertEquals(17, LevelHitPoints.withImprovement(sheet, null, sheet.scores, oneConstitution, CharacterLevel(8)))
        val before = sheet.scores.copy(constitution = AbilityScore(12))
        assertEquals(7, LevelHitPoints.withImprovement(sheet, null, before, oneConstitution, CharacterLevel(8)))
    }

    @Test
    fun minimumOnePrecedesRetroactiveIncreaseAndKeepsSpeciesAndSubclassGrants() {
        val sheet = thirdSheet(ClassBasis.SORCERER, 1, HeroSpecies.DWARF).second
        assertEquals(11, LevelHitPoints.withImprovement(sheet, 1, sheet.scores, constitution, CharacterLevel(8)))
        assertEquals(7, LevelHitPoints.withImprovement(sheet, 1, sheet.scores, constitution, CharacterLevel(4)))
        for (face in listOf(0, sheet.hitDie.value + 1)) {
            assertThrows(IllegalArgumentException::class.java) {
                LevelHitPoints.withImprovement(sheet, face, sheet.scores, constitution, CharacterLevel(4))
            }
        }
    }

    @Test
    fun fourthLevelAwardPreservesWoundsAndReplaysWithoutApplyingConstitutionTwice() {
        val (old, sheet) = thirdSheet(ClassBasis.FIGHTER, 13)
        val fresh = ActorRuntimeState.fresh(sheet)
        val wounded = fresh.copy(maxHp = fresh.maxHp - 5, currentHp = fresh.maxHp - 9)
        val award = FourthLevelGain.award(sheet, constitution.abilities, false, noDice)
        val after = award.apply(sheet, wounded)
        val fourth = old.copy(fourth = award)
        val advanced = growthSheet(ClassBasis.FIGHTER, fourth, constitution = 13)
        assertEquals(11, award.gain)
        assertEquals(wounded.maxHp + 11, after.maxHp)
        assertEquals(wounded.currentHp + 11, after.currentHp)
        assertEquals(4, after.maxHp - after.currentHp)
        assertEquals(advanced.maximumHp.value - 5, after.maxHp)
        val fifth = FifthLevelGain.award(advanced, false, noDice)
        assertEquals(8, fifth.gain)
        val atFifth = growthSheet(ClassBasis.FIGHTER, fourth.copy(fifth = fifth), constitution = 13)
        award.validate(atFifth)
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(fourth.copy(fifth = fifth)), LevelGain::class.java)
        assertEquals(atFifth.maximumHp.value, growthSheet(ClassBasis.FIGHTER, saved, constitution = 13).maximumHp.value)
        assertThrows(IllegalArgumentException::class.java) { CampaignLevels.next(atFifth.level) }
    }

    /** Creates only supported production receipts, keeping arithmetic-only higher-level examples separate. */
    private fun thirdSheet(basis: ClassBasis, con: Int, species: HeroSpecies? = null): Pair<LevelGain, CharacterSheet> {
        val second = LevelGain.award(growthSheet(basis, constitution = con, species = species), false, noDice)
        val atSecond = growthSheet(basis, second, con, species)
        val third = second.copy(third = ThirdLevelGain.award(atSecond, HeroSubclass.forClass(basis), false, noDice))
        return third to growthSheet(basis, third, con, species)
    }
}
