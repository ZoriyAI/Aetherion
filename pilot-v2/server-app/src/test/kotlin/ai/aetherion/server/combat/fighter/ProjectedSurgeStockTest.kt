package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

internal class ProjectedSurgeStockTest {
    /** [withFighterCounters] проецирует запас старого героя, не меняя исходное состояние без счётчика. */
    @Test
    fun historicalUnusedSurgeStockIsProjectedWithoutRewritingItsRuntime() {
        val first = growthSheet(ClassBasis.FIGHTER)
        val gain = LevelGain.award(first, false, DicePort { error("Fixed advancement must not roll") })
        val second = growthSheet(ClassBasis.FIGHTER, gain)
        val historical = ActorRuntimeState.fresh(second)
        val before = historical.resources.toList()
        assertNull(historical.resources.singleOrNull { it.pool == Pool.ACTION_SURGE })

        val projected = historical.withFighterCounters(second)

        assertEquals(RuntimePool(Pool.ACTION_SURGE, 1, 1), projected.resources.single { it.pool == Pool.ACTION_SURGE })
        assertEquals(before, historical.resources, "Projection must preserve the historical runtime")
        assertNull(historical.resources.singleOrNull { it.pool == Pool.ACTION_SURGE })
        assertEquals(projected, historical.withFighterCounters(second))
    }
}
