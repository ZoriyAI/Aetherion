package ai.aetherion.rules

import ai.aetherion.domain.DieSides
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceConditionsTest {
    private val f = InfluenceFixture

    @Test
    fun poisonedCancelsFriendlyAdvantageAndCombinesWithExhaustion() {
        val poisoned = f.condition(f.state(), f.hero, Condition.POISONED)
        val tired = TimedMasteryFixture.engine().apply(
            poisoned,
            f.trigger.copy(target = f.hero),
            Effect.ApplyCondition(Condition.EXHAUSTION),
        )
        val result = f.resolve(tired, f.influence(Attitude.FRIENDLY), 11)
        assertEquals(15, result.test?.total)
        assertFalse(requireNotNull(result.test).advantage)
        assertTrue(requireNotNull(result.test).success)
    }

    @Test
    fun hostileDoesNotEraseAnIndependentAdvantageOrStackWithPoison() {
        val advantage = f.modifier(f.state(), Modifier.Advantage)
        assertEquals(10, f.resolve(advantage, f.influence(Attitude.HOSTILE), 10).test?.natural)
        val poison = f.condition(f.state(), f.hero, Condition.POISONED)
        assertEquals(2, f.resolve(poison, f.influence(Attitude.HOSTILE), 18, 2).test?.natural)
    }

    @Test
    fun charmedIsBoundToTheSocialTargetAndCancelsHostility() {
        val engine = TimedMasteryFixture.engine()
        val charmed = engine.apply(f.state(), f.trigger, Effect.ApplyCondition(Condition.CHARMED))
        val social = f.resolve(charmed, f.influence(), 3, 18)
        assertTrue(requireNotNull(social.test).advantage)
        assertEquals(18, social.test?.natural)
        val hostile = f.resolve(charmed, f.influence(Attitude.HOSTILE), 10)
        assertFalse(requireNotNull(hostile.test).advantage)
        val other = engine.apply(f.state(), f.trigger.copy(source = f.other), Effect.ApplyCondition(Condition.CHARMED))
        assertFalse(requireNotNull(f.resolve(other, f.influence(), 10).test).advantage)
    }

    @Test
    fun frightenedUsesActualSightToTheSourceAndDoesNotPersistAttitudeModifiers() {
        val fear = TimedMasteryFixture.engine().apply(
            f.state(),
            f.trigger.copy(source = f.npc, target = f.hero),
            Effect.ApplyCondition(Condition.FRIGHTENED),
        )
        val seen = fear.copy(lines = mapOf((f.hero to f.npc) to TimedMasteryFixture.clear))
        assertEquals(11, f.resolve(seen, f.influence(Attitude.FRIENDLY), 11).test?.natural)
        val hidden = seen.copy(lines = mapOf((f.hero to f.npc) to SightLine(ai.aetherion.domain.Cover.TOTAL, false)))
        assertEquals(18, f.resolve(hidden, f.influence(Attitude.FRIENDLY), 3, 18).test?.natural)
    }

    @Test
    fun bonusDiceAndAutomaticFailureRemainTheSharedEngineRules() {
        val enhanced = f.modifier(f.state(), Modifier.BonusDie(DieSides(4)))
        assertEquals(17, f.resolve(enhanced, f.influence(), 8, 3).test?.total)
        val automatic = f.modifier(f.state(), Modifier.AutoFail)
        val result = f.resolve(automatic)
        assertTrue(requireNotNull(result.test).automaticFailure)
        assertEquals(0, f.action(result))
        assertFalse(requireNotNull(result.test).success)
    }

    @Test
    fun blindnessOrTheSpeakersDeafnessDoesNotPreventSpeakingToAHearingTarget() {
        val blind = f.condition(f.state(), f.hero, Condition.BLINDED)
        val deaf = f.condition(blind, f.hero, Condition.DEAFENED)
        val targetBlind = f.condition(deaf, f.npc, Condition.BLINDED)
        assertTrue(canInfluence(targetBlind, f.hero, f.npc))
        assertEquals(9, f.resolve(targetBlind, f.influence(), 9).test?.natural)
    }
}
