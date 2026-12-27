package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class InfluenceValidationTest {
    private val f = InfluenceFixture

    @Test
    fun unavailableActionWindowsAndActorsFailBeforeAnyDiceOrPayment() {
        val base = f.state()
        val source = base.fighters.getValue(f.hero)
        val variants = listOf(
            base.replace(source.copy(resources = emptyMap())),
            base.replace(source.copy(resources = source.resources + (Resource(Pool.ACTION) to Counter(0, 1)))),
            base.copy(timedMasteries = TimedMasteries()),
            TimedMasteryFixture.start(base, f.other),
            base.copy(window = Reaction(f.trigger, base.version, Effect.Heal(1), 1)),
            base.copy(awaitingConcentration = f.trigger),
            base.copy(fighters = base.fighters - f.npc),
            base.copy(fighters = base.fighters - f.hero, timedMasteries = TimedMasteries(), defensiveActions = DefensiveActions()),
        )
        for (state in variants) reject(state)
        assertFalse(canInfluence(base, f.hero, f.hero))
        assertFalse(canInfluence(base, ActorId("absent"), f.npc))
        assertThrows(IllegalArgumentException::class.java) {
            f.influence().resolve(TimedMasteryFixture.engine(), base, f.trigger.copy(target = f.hero), f.skills())
        }
    }

    @Test
    fun speechlessOrUnconsciousParticipantsAndDeafListenersAreUnavailable() {
        for (condition in listOf(
            Condition.INCAPACITATED,
            Condition.STUNNED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.UNCONSCIOUS,
        )) {
            reject(f.condition(f.state(), f.hero, condition))
            reject(f.condition(f.state(), f.npc, condition))
        }
        reject(f.condition(f.state(), f.npc, Condition.DEAFENED))
        for (actor in listOf(f.hero, f.npc)) {
            val state = f.state()
            val unit = state.fighters.getValue(actor)
            reject(state.replace(unit.update(hp = 0, track = DeathTrack(dead = true))))
        }
    }

    @Test
    fun anotherHeroesSkillSnapshotAndUnsupportedRulingsAreRejected() {
        val state = f.state()
        assertThrows(IllegalArgumentException::class.java) {
            f.influence().resolve(TimedMasteryFixture.engine(), state, f.trigger, f.skills(actor = f.other))
        }
        for (skill in Skill.entries.filter { it.usual != CheckAbility.CHA }) {
            assertThrows(IllegalArgumentException::class.java) { f.influence(skill = skill) }
        }
        for (score in listOf(-1, 0, 31, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { f.influence(intelligence = score) }
        }
        assertEquals(1, f.action(state))
    }

    @Test
    fun aSecondAttemptCannotSpendAnotherActionInTheSameTurn() {
        val state = f.state()
        assertTrue(canInfluence(state, f.hero, f.npc))
        val result = f.resolve(state, f.influence(), 9)
        reject(result)
        assertEquals(0, f.action(result))
        val nextTurn = TimedMasteryFixture.start(result, f.hero)
        assertTrue(canInfluence(nextTurn, f.hero, f.npc))
    }

    private fun reject(state: CombatState) {
        assertFalse(canInfluence(state, f.hero, f.npc))
        for (reception in Reception.entries) {
            val ruling = Influence(reception, Attitude.INDIFFERENT, Skill.PERSUASION, 10)
            assertThrows(IllegalArgumentException::class.java) { f.resolve(state, ruling) }
        }
    }
}
