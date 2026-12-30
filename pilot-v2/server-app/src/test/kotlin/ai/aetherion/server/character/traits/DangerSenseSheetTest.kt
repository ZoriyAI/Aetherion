package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class DangerSenseSheetTest {
    @Test
    fun onlySecondLevelBarbariansReceiveTheFeatureAfterAdvancement() {
        for (basis in ClassBasis.entries) {
            val first = growthSheet(basis)
            val original = ActorRuntimeState.fresh(first)
            assertFalse(original.toCombatant(first).dangerSense)
            val gain = LevelGain(null, LevelGain.fixedGain(first))
            val second = growthSheet(basis, gain)
            val advanced = gain.apply(first, original)
            val feature = advanced.toCombatant(second).dangerSense
            if (basis == ClassBasis.BARBARIAN) assertTrue(feature) else assertFalse(feature)
        }
    }
}
