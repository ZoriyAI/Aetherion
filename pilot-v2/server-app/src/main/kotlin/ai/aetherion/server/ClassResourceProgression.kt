package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.rules.ActionSurge
import ai.aetherion.rules.BarbarianRage
import ai.aetherion.rules.LayOnHands
import ai.aetherion.rules.MonkFocus
import ai.aetherion.rules.Pool
import ai.aetherion.rules.SecondWind

/**
 * Adapts existing feature-rule capacities to [RuntimePool] advancement; it does not define a second class resource table.
 * [LevelAward.apply] supplies the matching pre-award actor and sheet after validating their runtime state.
 * The four-to-five transition preserves every spent use: growing [LayOnHands] and [MonkFocus] capacities
 * grant only their increment, while unchanged Bard, Barbarian and Fighter stocks never refresh here.
 */
internal object ClassResourceProgression {
    /**
     * Preserves maximum-minus-left expenditure and unrelated pools while granting only actual capacity increases.
     * Absent unchanged pools remain lazy for historical saves; newly granted or growing absent pools start full.
     */
    fun advance(actor: ActorRuntimeState, sheet: CharacterSheet, scores: AbilityScores): List<RuntimePool> {
        val nextLevel = CampaignLevels.next(sheet.level)
        val previous = maximums(sheet, sheet.level)
        val next = maximums(sheet, nextLevel, scores)
        val advanced = actor.resources.map { stock ->
            val maximum = next[stock.pool] ?: return@map stock
            require(stock.maximum == previous.getValue(stock.pool))
            stock.copy(left = maximum - (stock.maximum - stock.left), maximum = maximum)
        }
        // Unchanged absent stocks keep historical lazy initialization and their wire representation.
        val granted = next.filter { (pool, maximum) -> previous[pool] != maximum && actor.resources.none { it.pool == pool } }
            .map { (pool, maximum) -> RuntimePool(pool, maximum, maximum) }
        return advanced + granted
    }

    private fun maximums(sheet: CharacterSheet, level: CharacterLevel, scores: AbilityScores = sheet.scores): Map<Pool, Int> =
        when (sheet.basis) {
            ClassBasis.PALADIN -> mapOf(Pool.LAY_ON_HANDS to LayOnHands(level).maximum)
            ClassBasis.BARBARIAN -> mapOf(Pool.RAGE to BarbarianRage(level).maximum)
            ClassBasis.BARD -> mapOf(Pool.BARDIC_INSPIRATION to requireNotNull(sheet.bardicAt(level, scores)).maximum)
            ClassBasis.MONK -> positiveMaximum(Pool.FOCUS, MonkFocus(level).maximum)
            ClassBasis.FIGHTER -> fighterMaximums(level)
            else -> emptyMap()
        }

    private fun positiveMaximum(pool: Pool, maximum: Int): Map<Pool, Int> = if (maximum > 0) mapOf(pool to maximum) else emptyMap()

    private fun fighterMaximums(level: CharacterLevel): Map<Pool, Int> =
        mapOf(Pool.SECOND_WIND to SecondWind(level).maximum) + positiveMaximum(Pool.ACTION_SURGE, ActionSurge(level).maximum)
}
