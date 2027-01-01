package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Characterizes the shared admission gate before damage or opportunity consumers spend Sneak Attack. */
internal class SneakAttackEligibilityTest {
    private val f = SneakAttackFixture

    @Test
    fun readinessStillRejectsAnAdvantagedSupportedHitBeforeAnyDamageDice() {
        val hit = f.hit(f.modify(f.state(), Modifier.Advantage), 15, 17)
        val source = hit.fighters.getValue(f.rogue)
        val target = hit.fighters.getValue(f.target)
        assertTrue(f.feature.eligible(hit, f.trigger))
        val blocked = listOf(
            hit.copy(sneakAttackUsed = setOf(f.rogue)),
            hit.replace(source.changeHealth(HealthChange.Death)),
            hit.replace(target.changeHealth(HealthChange.Death)),
        ) + listOf(
            Condition.INCAPACITATED,
            Condition.STUNNED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.UNCONSCIOUS,
        ).map { hit.replace(source.copy(conditions = setOf(it))) }
        var rolls = 0
        val health = HealthEffects(
            DamageRules(
                DicePort {
                    rolls++
                    1
                },
            ),
        )
        for (state in blocked) {
            val before = state.copy()
            assertFalse(f.feature.eligible(state, f.trigger))
            assertThrows(IllegalArgumentException::class.java) { health.resolve(state, f.trigger, f.damage()) }
            assertEquals(before, state)
        }
        assertEquals(0, rolls)
    }

    @Test
    fun attackValidationFollowsReadinessAndPrecedesDisadvantage() {
        val hit = f.hit()
        val incomplete = requireNotNull(hit.test).copy(total = null, disadvantage = true)
        val malformed = hit.copy(test = incomplete)
        assertFalse(f.feature.eligible(malformed.copy(sneakAttackUsed = setOf(f.rogue)), f.trigger))
        assertFalse(f.feature.eligible(malformed.copy(test = incomplete.copy(kind = RollKind.SAVING_THROW)), f.trigger))
        assertFalse(f.feature.eligible(malformed.copy(sight = null), f.trigger))
        assertThrows(IllegalArgumentException::class.java) { f.feature.eligible(malformed, f.trigger) }
    }

    @Test
    fun aPaidAttackDoesNotRequireRemainingActionOrReactionStock() {
        val hit = f.hit()
        val source = hit.fighters.getValue(f.rogue)
        val exhausted = hit.replace(
            source.copy(resources = source.resources.mapValues { (_, counter) -> Counter(0, counter.maximum) }),
        )
        val before = exhausted.copy()
        assertTrue(f.feature.eligible(exhausted, f.trigger))
        assertEquals(before, exhausted)
    }

    @Test
    fun advantageShortCircuitsAllySelectionAndRejectedHitsNeverReachIt() {
        var selections = 0
        val allies = object : AbstractSet<ActorId>() {
            override val size: Int get() = 1
            override fun iterator(): Iterator<ActorId> {
                selections++
                return setOf(f.ally).iterator()
            }
        }
        val feature = SneakAttack(1, allies)
        val advantaged = f.hit(f.modify(f.state(), Modifier.Advantage), 15, 17)
        assertTrue(feature.eligible(advantaged, f.trigger))
        assertEquals(0, selections)
        assertFalse(feature.eligible(advantaged.copy(sneakAttackUsed = setOf(f.rogue)), f.trigger))
        val disadvantaged = f.hit(f.modify(f.state(), Modifier.Disadvantage), 15, 17)
        assertFalse(feature.eligible(disadvantaged, f.trigger))
        assertEquals(0, selections)
        assertTrue(feature.eligible(f.hit(), f.trigger))
        assertEquals(1, selections)
    }
}
