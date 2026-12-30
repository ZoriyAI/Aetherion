package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Level four to five must increase capacity without treating advancement as a completed rest. */
internal class FifthClassCounterProgressionTest {
    @Test
    fun everyExistingClassExpenditureAndTheEntireActionEconomySurviveFifthLevelGrowth() {
        for (basis in ClassBasis.entries) {
            val sheet = growthSheet(basis, fourthFeatureGain(basis))
            val actor = ActorRuntimeState.fresh(sheet).withClassCounters(sheet)
            val old = actor.resources.filter { it.pool !in actionPools }
            for (spent in 0..(old.maxOfOrNull { it.maximum } ?: 0)) {
                assertPreserved(actor, sheet, spent)
            }
        }
    }

    private fun assertPreserved(actor: ActorRuntimeState, sheet: CharacterSheet, spent: Int) {
        val before = actor.copy(
            resources = actor.resources.map {
                if (it.pool in actionPools) it.copy(left = 0) else it.copy(left = (it.maximum - spent).coerceAtLeast(0))
            },
        )
        val after = ClassResourceProgression.advance(before, sheet, sheet.scores)
        assertEquals(before.resources.filter { it.pool in actionPools }, after.filter { it.pool in actionPools })
        before.resources.filter { it.pool !in actionPools }.forEach { previous ->
            val next = after.single { it.pool == previous.pool }
            assertEquals(expectedMaximum(sheet.basis, previous.pool, previous.maximum), next.maximum, "${sheet.basis} ${previous.pool}")
            assertEquals(previous.maximum - previous.left, next.maximum - next.left, "${sheet.basis} ${previous.pool}")
        }
    }

    @Test
    fun historicalMissingPoolsOnlyMaterialiseWhenTheirCapacityGrows() {
        for (basis in ClassBasis.entries) {
            val sheet = growthSheet(basis, fourthFeatureGain(basis))
            val actor = ActorRuntimeState.fresh(sheet)
            val after = ClassResourceProgression.advance(actor, sheet, sheet.scores)
            val extra = when (basis) {
                ClassBasis.PALADIN -> listOf(RuntimePool(Pool.LAY_ON_HANDS, 25, 25))
                ClassBasis.MONK -> listOf(RuntimePool(Pool.FOCUS, 5, 5))
                else -> emptyList()
            }
            assertEquals(actor.resources + extra, after, basis.name)
            assertEquals(3, actor.resources.size)
        }
    }

    private fun expectedMaximum(basis: ClassBasis, pool: Pool, previous: Int): Int = when {
        basis == ClassBasis.PALADIN && pool == Pool.LAY_ON_HANDS -> 25
        basis == ClassBasis.MONK && pool == Pool.FOCUS -> 5
        else -> previous
    }

    private val actionPools = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
}
