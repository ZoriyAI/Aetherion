package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

internal class CampaignRestResourcesTest {
    private val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))

    @Test
    fun completedShortRestUsesExistingFeaturePolicyWithoutRefreshingActions() {
        val fresh = ActorRuntimeState.fresh(sheet)
        val before = fresh.copy(
            resources = fresh.resources.map { it.copy(left = 0) } + listOf(
                RuntimePool(Pool.FOCUS, 0, 2),
                RuntimePool(Pool.RAGE, 0, 2),
                RuntimePool(Pool.CHANNEL_DIVINITY, 0, 3),
            ),
        )
        val after = CampaignRest.begin(sheet, before, 0, RestKind.SHORT).actor
        val pools = after.resources.associate { it.pool to it.left }
        assertEquals(2, pools[Pool.FOCUS])
        assertEquals(1, pools[Pool.RAGE])
        assertEquals(1, pools[Pool.CHANNEL_DIVINITY])
        listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION).forEach { assertEquals(0, pools[it]) }
    }

    @Test
    fun healingCapsAtMaximumAndUsesTheNegativeConstitutionMinimum() {
        val almostFull = ActorRuntimeState.fresh(sheet).copy(currentHp = sheet.maximumHp.value - 1)
        val capped = CampaignRest.spend(sheet, almostFull, 60, DicePort { 10 })
        assertEquals(1, capped.healed)
        val frail = characterInput(ClassBasis.FIGHTER).copy(constitution = 3).build(hero(ClassBasis.FIGHTER))
        val hurt = ActorRuntimeState.fresh(frail).copy(currentHp = 1)
        val minimum = CampaignRest.spend(frail, hurt, 60, DicePort { 1 })
        assertEquals(1, minimum.healed)
        assertEquals(2, minimum.actor.currentHp)
    }

    @Test
    fun sleepEndsConcentrationAndRestoresReducedMaximumWithoutRemovingIndependentUnconsciousness() {
        val fresh = ActorRuntimeState.fresh(sheet)
        val reduced = fresh.copy(currentHp = 1, maxHp = fresh.maxHp - 2, concentration = "spell:light")
        val rested = CampaignRest.begin(sheet, reduced, 100, RestKind.LONG).actor
        assertEquals(sheet.maximumHp.value, rested.maxHp)
        assertNull(rested.concentration)
        val unconscious = fresh.copy(
            conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
            conditionInstances = listOf(RuntimeCondition(Condition.UNCONSCIOUS, "effect", 1, null)),
        )
        val stillUnconscious = CampaignRest.begin(sheet, unconscious, 100, RestKind.LONG).actor
        assertEquals(unconscious.conditionInstances, stillUnconscious.conditionInstances)
        assertEquals(unconscious.conditions, stillUnconscious.conditions)
    }
}
