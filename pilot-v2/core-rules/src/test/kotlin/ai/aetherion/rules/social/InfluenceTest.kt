package ai.aetherion.rules

import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceTest {
    private val f = InfluenceFixture

    @Test
    fun willingnessAndUnwillingnessSpendTheActionWithoutSamplingDiceOrReusingAStaleTest() {
        for (reception in listOf(Reception.WILLING, Reception.UNWILLING)) {
            val old = TestResult(f.trigger, RollKind.ABILITY_CHECK, 20, 26, 15, true)
            val state = f.state().copy(test = old)
            val ruling = Influence(reception, Attitude.HOSTILE, Skill.DECEPTION, 30)
            val result = f.resolve(state, ruling)
            assertEquals(0, f.action(result))
            assertEquals(1, f.action(state))
            assertNull(result.test)
            assertEquals(state.version + 1, result.version)
            assertEquals(state.fighters.getValue(f.npc), result.fighters.getValue(f.npc))
        }
    }

    @Test
    fun allFourSocialSkillsUseCharismaAndTheHeroesOwnTraining() {
        for (skill in listOf(Skill.DECEPTION, Skill.INTIMIDATION, Skill.PERFORMANCE, Skill.PERSUASION)) {
            val ruling = f.influence(skill = skill)
            for ((rank, bonus) in listOf(SkillTraining.UNTRAINED to 3, SkillTraining.PROFICIENT to 6, SkillTraining.EXPERTISE to 9)) {
                val state = f.state()
                val result = ruling.resolve(TimedMasteryFixture.engine(9), state, f.trigger, f.skills(rank))
                val test = requireNotNull(result.test)
                assertEquals(9 + bonus, test.total)
                assertEquals(15, test.targetNumber)
                assertEquals(RollKind.ABILITY_CHECK, test.kind)
                assertEquals(f.trigger, test.trigger)
                assertEquals(0, f.action(result))
                assertEquals(state.version + 2, result.version)
            }
        }
    }

    @Test
    fun intelligenceSetsTheDcFloorAndEqualitySucceeds() {
        val ordinary = f.resolve(f.state(), f.influence(intelligence = 14), 9)
        assertEquals(15, ordinary.test?.targetNumber)
        assertTrue(requireNotNull(ordinary.test).success)
        val intelligent = f.resolve(f.state(), f.influence(intelligence = 22), 15)
        assertEquals(22, intelligent.test?.targetNumber)
        assertFalse(requireNotNull(intelligent.test).success)
        assertTrue(requireNotNull(f.resolve(f.state(), f.influence(intelligence = 22), 16).test).success)
    }

    @Test
    fun naturalTwentyIsNotAutomaticSuccessAndNaturalOneIsNotAutomaticFailure() {
        assertFalse(requireNotNull(f.resolve(f.state(), f.influence(intelligence = 30), 20).test).success)
        val success = f.influence().resolve(TimedMasteryFixture.engine(1), f.state(), f.trigger, highSkills())
        assertTrue(requireNotNull(success.test).success)
        assertFalse(success.test?.critical ?: true)
    }

    @Test
    fun friendlyAndHostileAttitudesApplyOnlyToThisRollAndLeaveModifiersUntouched() {
        for ((attitude, natural) in listOf(Attitude.FRIENDLY to 18, Attitude.HOSTILE to 2)) {
            val state = f.modifier(f.state(), Modifier.Flat(1))
            val result = f.resolve(state, f.influence(attitude), 2, 18)
            assertEquals(natural, result.test?.natural)
            assertEquals(attitude == Attitude.FRIENDLY, result.test?.advantage)
            assertEquals(state.fighters.getValue(f.hero).modifiers, result.fighters.getValue(f.hero).modifiers)
            val next = f.skills().attempt(TimedMasteryFixture.engine(11), result, f.trigger.turn, Skill.PERSUASION, DifficultyClass(15))
            assertEquals(11, next.test?.natural)
            assertFalse(requireNotNull(next.test).advantage)
        }
    }

    private fun highSkills(): HeroSkills {
        val score = ai.aetherion.domain.AbilityScore(30)
        val values = ai.aetherion.domain.AbilityScores(score, score, score, score, score, score)
        return HeroSkills(f.hero, ai.aetherion.domain.CharacterLevel(20), values, mapOf(Skill.PERSUASION to SkillTraining.EXPERTISE))
    }
}
