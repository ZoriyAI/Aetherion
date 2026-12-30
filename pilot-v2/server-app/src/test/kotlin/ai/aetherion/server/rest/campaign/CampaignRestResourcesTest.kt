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
        val monk = growthSheet(ClassBasis.MONK)
        val advanced = growthSheet(ClassBasis.MONK, LevelGain(null, LevelGain.fixedGain(monk)))
        checkRest(advanced, Pool.FOCUS, 2, 2)
        checkRest(growthSheet(ClassBasis.BARBARIAN), Pool.RAGE, 2, 1)
        checkRest(growthSheet(ClassBasis.CLERIC), Pool.CHANNEL_DIVINITY, 3, 1)
    }

    private fun checkRest(owner: CharacterSheet, pool: Pool, maximum: Int, expected: Int) {
        val fresh = ActorRuntimeState.fresh(owner)
        val before = fresh.copy(resources = fresh.resources.map { it.copy(left = 0) } + RuntimePool(pool, 0, maximum))
        val after = CampaignRest.begin(owner, before, 0, RestKind.SHORT).actor
        val pools = after.resources.associate { it.pool to it.left }
        assertEquals(expected, pools[pool])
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
