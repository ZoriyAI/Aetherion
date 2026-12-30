package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

internal class ClassCounterThirdLevelRuntimeTest {
    private val noDice = DicePort { error("Fixed progression must not roll") }
    private val classes = listOf(ClassBasis.BARBARIAN, ClassBasis.MONK, ClassBasis.PALADIN, ClassBasis.FIGHTER, ClassBasis.BARD)

    @Test
    fun `third level validates and reopens every exhausted class counter without a free rest`() {
        classes.forEach { basis ->
            val secondGain = secondGain(basis)
            val second = growthSheet(basis, secondGain)
            val funded = ActorRuntimeState.fresh(second).withClassCounters(second)
            val before = funded.copy(resources = funded.resources.map { it.copy(left = 0) })
            val gain = ThirdLevelGain.award(second, HeroSubclass.forClass(basis), false, noDice)
            val third = growthSheet(basis, secondGain.copy(third = gain))
            val after = gain.apply(second, before)
            assertEquals(third.level.value, 3)
            assertEquals(third.maximumHp.value, after.toCombatant(third).actor.maxHp.value)
            assertEquals(thirdStocks(basis), after.resources.filter { it.pool !in actions })
            assertEquals(before.resources.filter { it.pool in actions }, after.resources.filter { it.pool in actions })
            val reopened = trialJson.readValue(trialJson.writeValueAsBytes(after), ActorRuntimeState::class.java)
            assertEquals(after, reopened)
            assertEquals(after.toCombatant(third), reopened.toCombatant(third))
            assertEquals(after.resources, reopened.withClassCounters(third).resources)
        }
    }

    @Test
    fun `legacy absent stocks resolve the full third-level entitlement after save and resume`() {
        classes.forEach { basis ->
            val secondGain = secondGain(basis)
            val second = growthSheet(basis, secondGain)
            val before = ActorRuntimeState.fresh(second)
            val gain = ThirdLevelGain.award(second, HeroSubclass.forClass(basis), false, noDice)
            val third = growthSheet(basis, secondGain.copy(third = gain))
            val after = gain.apply(second, before)
            val reopened = trialJson.readValue(trialJson.writeValueAsBytes(after), ActorRuntimeState::class.java)
            val counters = reopened.withClassCounters(third).resources
            val expected = thirdStocks(basis).map { it.copy(left = it.maximum) }
            assertEquals(expected, counters.filter { it.pool !in actions })
            reopened.toCombatant(third)
            assertEquals(3, before.resources.size)
        }
    }

    private fun secondGain(basis: ClassBasis): LevelGain = LevelGain.award(growthSheet(basis), false, noDice)

    /** All uses were spent at level2; only the actual capacity increase is now available. */
    private fun thirdStocks(basis: ClassBasis): List<RuntimePool> = when (basis) {
        ClassBasis.BARBARIAN -> listOf(RuntimePool(Pool.RAGE, 1, 3))
        ClassBasis.MONK -> listOf(RuntimePool(Pool.FOCUS, 1, 3))
        ClassBasis.PALADIN -> listOf(RuntimePool(Pool.LAY_ON_HANDS, 5, 15))
        ClassBasis.FIGHTER -> listOf(RuntimePool(Pool.SECOND_WIND, 0, 2), RuntimePool(Pool.ACTION_SURGE, 0, 1))
        ClassBasis.BARD -> listOf(RuntimePool(Pool.BARDIC_INSPIRATION, 0, 1))
        else -> error("No resource fixture for $basis")
    }

    private val actions = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
}
