package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Exercises Font of Inspiration through the completed-rest entry point, not only its feature helper. */
internal class BardicShortRestTest : LongRestFixture() {
    private val pool = Resource(Pool.BARDIC_INSPIRATION)

    @Test
    fun completedRestPreservesSpentUsesBelowFiveAndRestoresAllUsesAtFive() {
        for (level in 1..5) {
            val actor = bard(Counter(0, 3))
            val result = completed(actor).recoverFeatures(actor, bardProfile(level))
            assertEquals(Counter(if (level < 5) 0 else 3, 3), result.resources[pool], "Bard level $level")
            assertEquals(Counter(0, 3), actor.resources[pool])
        }
    }

    @Test
    fun interruptedLongRestGrantsTheSameBenefitOnlyAfterAFullHour() {
        fun interrupted(minutes: Int, level: Int): Counter {
            val rest = LongRest.start(bard(Counter(1, 3)), bardProfile(level), RestMinute(0))
            val result = rest.light(minutes).interrupt(owner, LongRestInterruption.DAMAGE)
            return result.combatant.resources.getValue(pool)
        }
        assertEquals(Counter(1, 3), interrupted(59, 5))
        assertEquals(Counter(1, 3), interrupted(60, 4))
        assertEquals(Counter(3, 3), interrupted(60, 5))
    }

    @Test
    fun typedFeaturePreservesUnrelatedRestPoliciesAndDoesNotMaterialiseAbsentUses() {
        val actor = bard(Counter(1, 3))
        val rest = completed(actor)
        val ordinary = rest.recoverFeatures(actor, profile)
        val recovered = rest.recoverFeatures(actor, bardProfile(5))
        assertEquals(Counter(1, 3), ordinary.resources[pool])
        assertEquals(Counter(3, 3), recovered.resources[pool])
        assertEquals(ordinary.resources - pool, recovered.resources - pool)
        assertEquals(ordinary.actor, recovered.actor)
        assertEquals(Counter(0, 1), recovered.resources[Resource(Pool.REACTION)])
        assertEquals(Counter(2, 10), recovered.resources[Resource(Pool.LAY_ON_HANDS)])
        assertEquals(Counter(0, 1), recovered.resources[Resource(Pool.ARCANE_RECOVERY)])
        assertEquals(Counter(1, 3), rest.recoverFeatures(actor, bardProfile(4)).resources[pool])
        val untouched = actor.copy(resources = actor.resources - pool)
        assertFalse(pool in completed(untouched).recoverFeatures(untouched, bardProfile(5)).resources)
    }

    @Test
    fun eligibleRecoveryUsesFeatureCounterValidation() {
        val malformed = bard(Counter(0, 4))
        assertThrows(IllegalArgumentException::class.java) {
            completed(malformed).recoverFeatures(malformed, bardProfile(5))
        }
        val full = bard(Counter(3, 3))
        assertEquals(Counter(3, 3), completed(full).recoverFeatures(full, bardProfile(5)).resources[pool])
    }

    private fun bard(counter: Counter): Combatant = unit().copy(
        resources = unit().resources + mapOf(
            pool to counter,
            Resource(Pool.LAY_ON_HANDS) to Counter(2, 10),
            Resource(Pool.ARCANE_RECOVERY) to Counter(0, 1),
        ),
    )

    private fun bardProfile(level: Int) = LongRestProfile(
        profile.constitution,
        profile.normalMaximumHp,
        profile.allHitDice,
        profile.availableHitDice,
        bardicInspiration = BardicInspiration(CharacterLevel(level), 3),
    )

    private fun completed(actor: Combatant) = ShortRest.complete(
        owner,
        actor.actor.hp,
        actor.actor.maxHp,
        profile.constitution,
        emptyList(),
        60,
        emptySet(),
    )
}
