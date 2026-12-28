package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LayOnHandsRestTest : LongRestFixture() {
    private val feature = LayOnHands(CharacterLevel(2))
    private val pool = Resource(Pool.LAY_ON_HANDS)

    @Test
    fun shortRestAndInterruptedLongRestKeepSpentStockButCompletedLongRestRestoresIt() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(3, 10)))
        val short = ShortRest.complete(owner, actor.actor.hp, actor.actor.maxHp, profile.constitution, emptyList(), 60, emptySet())
        assertEquals(Counter(3, 10), feature.uses(short.recoverFeatures(actor, profile)))
        val interrupted = start(actor).light(60).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(Counter(3, 10), feature.uses(interrupted.combatant))
        val completed = start(actor).sleep(480).done()
        assertEquals(Counter(10, 10), feature.uses(completed.combatant))
    }

    @Test
    fun restsDoNotMaterialiseUntouchedStockAndGrowthRetainsSpentPointsUntilLongRest() {
        val completed = start().sleep(480).done().combatant
        assertFalse(pool in completed.resources)
        val old = unit().copy(resources = unit().resources + (pool to Counter(1, 5)))
        assertEquals(Counter(6, 10), feature.uses(old))
        assertEquals(Counter(10, 10), feature.uses(start(old).sleep(480).done().combatant))
    }

    @Test
    fun invalidStoredMaximaCannotBeReinterpretedAsExtraStock() {
        for (maximum in listOf(0, 4, 6, 15, Int.MAX_VALUE)) {
            val actor = unit().copy(resources = unit().resources + (pool to Counter(0, maximum)))
            assertThrows(IllegalArgumentException::class.java) { feature.uses(actor) }
        }
    }
}
