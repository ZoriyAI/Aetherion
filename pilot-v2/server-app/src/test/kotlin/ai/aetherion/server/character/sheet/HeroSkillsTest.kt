package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.Condition
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Effect
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.RequiredSense
import ai.aetherion.rules.Skill
import ai.aetherion.rules.SkillTraining
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class HeroSkillsTest : CombatFixture() {
    private val scores =
        AbilityScores(AbilityScore(16), AbilityScore(9), AbilityScore(12), AbilityScore(10), AbilityScore(15), AbilityScore(8))
    private val perception = Skill.PERCEPTION
    private val sight = RequiredSense.SIGHT
    private val expert = HeroSkills(source, CharacterLevel(5), scores, mapOf(perception to SkillTraining.EXPERTISE))

    @Test
    fun allSkillsAndEveryProficiencyBoundaryUseACharacterSnapshot() {
        assertEquals(18, Skill.entries.size)
        val expected = listOf(2, 3, 4, 5, 6).flatMap { List(4) { _ -> it } }
        val ranks = mutableMapOf(perception to SkillTraining.PROFICIENT)
        val profiles = (1..20).map { HeroSkills(source, CharacterLevel(it), scores, ranks) }
        ranks[perception] = SkillTraining.EXPERTISE
        assertEquals(expected, profiles.map { it.bonus(perception) - 2 })
        assertEquals(-1, expert.bonus(Skill.STEALTH))
        assertEquals(14, profiles.first().passivePerception(initial(), sight))
        assertEquals(18, expert.passivePerception(initial(), sight))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun tenOnActiveCheckEqualsPassivePerceptionForTheSameExpert() {
        faces.add(10)
        val before = initial()
        val result = expert.attempt(engine, before, turn, perception, DifficultyClass(18))
        assertEquals(expert.passivePerception(before, sight), result.test?.total)
        assertEquals(true, result.test?.success)
        assertEquals(source, result.test?.trigger?.source)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun anUnusualApproachChangesAbilityAndRetainsTheProficiency() {
        val hero = HeroSkills(source, CharacterLevel(5), scores, mapOf(Skill.INTIMIDATION to SkillTraining.PROFICIENT))
        assertEquals(2, hero.bonus(Skill.INTIMIDATION))
        faces.add(10)
        val roll = hero.attempt(engine, initial(), turn, Skill.INTIMIDATION, DifficultyClass(16), CheckAbility.STR)
        assertEquals(16, roll.test?.total)
        assertEquals(true, roll.test?.success)
    }

    @Test
    fun petrificationAloneBlocksActiveSearchButDoesNotImposeUnawareness() {
        val self = trigger.copy(target = source)
        val stone = initial().step(Effect.ApplyCondition(Condition.PETRIFIED), self)
        RequiredSense.entries.forEach { assertEquals(18, expert.passivePerception(stone, it)) }
        val blind = stone.step(Effect.ApplyCondition(Condition.BLINDED), self)
        assertNull(expert.passivePerception(blind, sight))
        assertEquals(18, expert.passivePerception(blind, RequiredSense.HEARING))
        val unconscious = stone.step(Effect.ApplyCondition(Condition.UNCONSCIOUS), self)
        assertNull(expert.passivePerception(unconscious, RequiredSense.HEARING))
        assertThrows(IllegalArgumentException::class.java) { expert.attempt(engine, stone, turn, perception, DifficultyClass(12)) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun passiveModifiersIncludeConditionsAndNeverRollAnyDice() {
        val enhanced = fighter(source, modifiers = listOf(Modifier.Advantage, Modifier.Advantage, Modifier.Flat(1)))
        val base = initial(attacker = enhanced)
        assertEquals(24, expert.passivePerception(base, sight))
        val poison = base.step(Effect.ApplyCondition(Condition.POISONED), trigger.copy(target = source))
        assertEquals(19, expert.passivePerception(poison, sight))
        val tired = poison.step(Effect.ApplyCondition(Condition.EXHAUSTION), trigger.copy(target = source))
        assertEquals(17, expert.passivePerception(tired, sight))
        val impaired = initial(attacker = fighter(source, modifiers = listOf(Modifier.Disadvantage)))
        assertEquals(13, expert.passivePerception(impaired, sight))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun oneHerosBlindnessDoesNotPreventHearingOrBlindTheOtherHero() {
        val blind = initial().step(Effect.ApplyCondition(Condition.BLINDED), trigger.copy(target = source))
        val companion = HeroSkills(target, CharacterLevel(5), scores, emptyMap())
        assertNull(expert.passivePerception(blind, sight))
        assertEquals(18, expert.passivePerception(blind, RequiredSense.HEARING))
        assertEquals(12, companion.passivePerception(blind, sight))
        assertNull(expert.passivePerception(initial(attacker = fighter(source, 0)), sight))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun anImpossibleVisualSearchUsesNoDiceButHearingIsStillAvailable() {
        val blind = initial().step(Effect.ApplyCondition(Condition.BLINDED), trigger.copy(target = source))
        assertThrows(IllegalArgumentException::class.java) {
            expert.attempt(engine, blind, turn, perception, DifficultyClass(16), sense = sight)
        }
        assertTrue(thrown.isEmpty())
        faces.add(8)
        val heard = expert.attempt(engine, blind, turn, perception, DifficultyClass(16), sense = RequiredSense.HEARING)
        assertTrue(requireNotNull(heard.test).success)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun unresolvedBonusDiceAndUnfinishedDecisionsCannotSilentlyChangeResults() {
        val unresolved = initial(attacker = fighter(source, modifiers = listOf(Modifier.BonusDie(DieSides(4)))))
        assertThrows(IllegalArgumentException::class.java) { expert.passivePerception(unresolved, sight) }
        val pending = initial().step(Effect.OpenReactionWindow(Effect.Heal(1)))
        assertThrows(IllegalArgumentException::class.java) { expert.attempt(engine, pending, turn, perception, DifficultyClass(15)) }
        assertTrue(thrown.isEmpty())
    }
}

internal class BookBoundaryTest : CombatFixture() {
    @Test
    fun naturalTwentyCanFailAnOrdinarySaveButRecoversOneHpOnADeathSave() {
        faces.addAll(listOf(20, 20))
        val ordinary = initial().step(Effect.SavingThrow(0, DifficultyClass(25)))
        assertFalse(requireNotNull(ordinary.test).success)
        val awakened = initial(fighter(target, 0)).step(Effect.DeathSave(-15), self)
        assertEquals(1, awakened.victim.actor.hp.value)
        assertEquals(0, awakened.victim.death.successes)
        assertFalse(awakened.victim.death.stable)
    }

    @Test
    fun totalTwentyIsNotACriticalAndANaturalOneCanPassANormalSave() {
        faces.addAll(listOf(15, 1))
        val attack = requireNotNull(initial().step(shot).test)
        assertEquals(20, attack.total)
        assertTrue(attack.success)
        assertFalse(attack.critical)
        val success = initial().step(Effect.SavingThrow(10, DifficultyClass(11)))
        assertTrue(requireNotNull(success.test).success)
    }
}
