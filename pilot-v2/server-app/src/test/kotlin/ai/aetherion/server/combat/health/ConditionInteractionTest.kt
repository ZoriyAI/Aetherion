package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.Condition
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Effect
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.Skill
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class ConditionInteractionTest : CombatFixture() {
    private val third = ActorId("third")
    private val other = Trigger(third, target, turn)
    private val own = Trigger(source, source, turn)
    private val roster = initial().let { it.copy(fighters = it.fighters + (third to fighter(third))) }
    private val grapple = Effect.ApplyCondition(Condition.GRAPPLED)
    private val charm = Effect.ApplyCondition(Condition.CHARMED)

    @Test
    fun forcedMovementRespectsEachGrappleRangeAndItsBoundary() {
        val held = roster.step(grapple).step(Effect.ApplyCondition(Condition.GRAPPLED, Feet(10)), other)
        val close = held.step(Effect.ForcedMovement(Point3(5.0, 0.0, 0.0), Feet(5)))
        assertEquals(2, close.victim.instancesOf(Condition.GRAPPLED).size)
        val far = close.step(Effect.ForcedMovement(Point3(10.0, 0.0, 0.0), Feet(5)))
        assertEquals(third, far.victim.instancesOf(Condition.GRAPPLED).single().source)
        val free = far.step(Effect.ForcedMovement(Point3(15.0, 0.0, 0.0), Feet(5)))
        assertFalse(Condition.GRAPPLED in free.victim.conditions)
        assertEquals(30.0, free.victim.movementLeft)
        assertThrows<IllegalArgumentException> { far.step(grapple) }
        assertThrows<IllegalArgumentException> { Effect.ApplyCondition(Condition.STUNNED, Feet(10)) }
    }

    @Test
    fun losingOneGrapplerDoesNotReleaseTheOtherHold() {
        val held = roster.step(grapple).step(grapple, other)
        val stunned = held.step(Effect.ApplyCondition(Condition.STUNNED), own)
        assertEquals(third, stunned.victim.instancesOf(Condition.GRAPPLED).single().source)
        assertThrows<IllegalArgumentException> { stunned.step(grapple) }
        val free = stunned.step(damage(60), Trigger(third, third, turn))
        assertTrue(free.fighters.getValue(third).death.dead)
        assertFalse(Condition.GRAPPLED in free.victim.conditions)
        val restored = free.step(Effect.RemoveCondition(Condition.STUNNED), own)
        assertFalse(Condition.GRAPPLED in restored.victim.conditions)
    }

    @Test
    fun movingTheGrapplerCanReleaseAHoldButDoesNotInventASource() {
        val start = fighter(target).tweaked(conditions = setOf(Condition.GRAPPLED))
        val held = initial(start).step(grapple)
        val free = held.step(Effect.ForcedMovement(Point3(6.0, 0.0, 0.0), Feet(6)), own)
        assertEquals(null, free.victim.instancesOf(Condition.GRAPPLED).single().source)
    }

    @Test
    fun socialAdvantageRequiresTheMatchingCharmerAndInterlocutor() {
        val normal = AbilityScore(10)
        val scores = AbilityScores(normal, normal, normal, normal, normal, normal)
        val hero = HeroSkills(source, CharacterLevel(1), scores, emptyMap())
        val dc = DifficultyClass(12)
        val state = roster.step(charm)
        faces.addAll(listOf(2, 17, 3, 4, 5))
        val social = hero.attempt(engine, state, turn, Skill.PERSUASION, dc, socialTarget = target)
        assertEquals(17, social.test?.natural)
        assertEquals(3, hero.attempt(engine, state, turn, Skill.PERCEPTION, dc).test?.natural)
        assertEquals(4, hero.attempt(engine, state, turn, Skill.PERSUASION, dc, socialTarget = third).test?.natural)
        val someoneElse = roster.step(charm, other)
        assertEquals(5, hero.attempt(engine, someoneElse, turn, Skill.PERSUASION, dc, socialTarget = target).test?.natural)
        assertEquals(List(5) { 20 }, thrown)
    }
}
