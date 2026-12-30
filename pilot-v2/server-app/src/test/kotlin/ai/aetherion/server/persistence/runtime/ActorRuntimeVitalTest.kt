package ai.aetherion.server

import ai.aetherion.rules.Condition
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class ActorRuntimeVitalTest {
    private val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
    private val fresh = ActorRuntimeState.fresh(sheet)

    @Test
    fun zeroHpAndIndependentUnconsciousnessRetainDifferentSources() {
        val sleeping = RuntimeCondition(Condition.UNCONSCIOUS, "sleep-caster", 2L, null)
        val state = fresh.copy(
            currentHp = 0,
            conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
            conditionInstances = listOf(sleeping),
            unconsciousFromHp = true,
            death = RuntimeDeath(1, 2, false, false),
        )
        val unit = reopen(state).toCombatant(sheet)
        assertEquals(true, unit.isUnconsciousFromHp())
        assertEquals(setOf(sleeping.instance()), unit.recordedConditionInstances())
        assertEquals(state, reopen(state.update(unit)))
    }

    @Test
    fun stableZeroHpAndDeadStatesReopenWithoutHealingOrLosingDeathTrack() {
        val stable = fresh.copy(
            currentHp = 0,
            conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
            unconsciousFromHp = true,
            death = RuntimeDeath(0, 0, true, false),
        )
        val dead = fresh.copy(currentHp = 0, death = RuntimeDeath(0, 0, false, true))
        listOf(stable, dead).forEach { state -> assertEquals(state, reopen(state.update(state.toCombatant(sheet)))) }
    }

    @Test
    fun exhaustionRetainsIndependentApplicationsAndStartingConditionFallback() {
        val effects = listOf(
            RuntimeCondition(Condition.EXHAUSTION, "weather", 3L, null),
            RuntimeCondition(Condition.EXHAUSTION, "march", 4L, null),
        )
        val state = fresh.copy(conditions = setOf(Condition.EXHAUSTION), conditionInstances = effects)
        assertEquals(2, reopen(state).toCombatant(sheet).exhaustionLevel)
        assertEquals(2, state.view()["exhaustion"])
        val fallback = fresh.copy(conditions = setOf(Condition.EXHAUSTION))
        assertEquals(1, fallback.view()["exhaustion"])
        assertEquals(fallback, fallback.update(fallback.toCombatant(sheet)))
    }

    @Test
    fun impossibleVitalStatesAndConcentrationAreRejected() {
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(currentHp = -1) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(currentHp = fresh.maxHp + 1) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(maxHp = 0) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(currentHp = 0) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(death = RuntimeDeath(1, 0, false, false)) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(unconsciousFromHp = true) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(lastLongRest = -1L) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(availableHitDice = listOf(10, 10)).toCombatant(sheet) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(availableHitDice = List(CampaignLevels.supported.last + 1) { 10 }) }
        assertThrows(IllegalArgumentException::class.java) {
            fresh.copy(
                currentHp = 0,
                conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
                unconsciousFromHp = true,
                concentration = "hex",
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            fresh.copy(conditions = setOf(Condition.INCAPACITATED), concentration = "hex")
        }
    }
}
