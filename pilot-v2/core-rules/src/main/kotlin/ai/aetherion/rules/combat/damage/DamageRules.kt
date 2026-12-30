package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass

data class Impact(
    val rolled: Int,
    val afterReduction: Int,
    val afterResistance: Int,
    val taken: Int,
    val absorbed: Int,
    val concentrationDc: DifficultyClass?,
    /** Number of additional d6 actually rolled for the first-hit rider, including any critical doubling. */
    val firstHitDice: Int = 0,
)

/**
 * Resolves rolled damage, reduction, resistance and vulnerability before delegating vitality to [CombatantHealth].
 * [Impact] records the actual temporary absorption from the resolved actor; no second HP calculation is performed here.
 */
internal class DamageRules(private val dice: DicePort) {
    fun apply(
        fighter: Combatant,
        damage: Effect.DealDamage,
        critical: Boolean,
        half: Boolean,
        sneakDice: Int = 0,
        firstHitDice: Int = 0,
    ): Pair<Combatant, Impact> {
        val strike = damage.strike
        require(sneakDice in 0..10 && firstHitDice in 0..BarbarianRage.DAMAGE_BONUS)
        val multiplier = if (critical) 2 else 1
        val value = roll(damage, multiplier, sneakDice + firstHitDice)
        val raw = if (half) value / 2 else value
        val mods = fighter.modifiers.values
        val immune = fighter.body?.traits?.immuneDamage?.contains(strike.type) == true
        val reduced = if (immune) 0 else reduce(raw, strike.type, mods)
        val resisted = if (fighter.resists(strike.type)) reduced / 2 else reduced
        val taken = if (fighter.vulnerable(strike.type)) Math.multiplyExact(resisted, 2) else resisted
        val next = fighter.changeHealth(HealthChange.Damage(taken, critical))
        val absorbed = fighter.actor.tempHp.value - next.actor.tempHp.value
        val dc = if (taken > 0 && next.actor.activeConcentrations.isNotEmpty()) {
            DifficultyClass((taken / 2).coerceIn(10, 30))
        } else {
            null
        }
        return next to Impact(value, reduced, resisted, taken, absorbed, dc, firstHitDice * multiplier)
    }

    private fun Combatant.resists(type: DamageType): Boolean = rageResists(type) ||
        Condition.PETRIFIED in conditions ||
        body?.traits?.resistantDamage?.contains(type) == true ||
        Modifier.Resistance(type) in modifiers.values

    private fun Combatant.vulnerable(type: DamageType): Boolean = body?.traits?.vulnerableDamage?.contains(type) == true ||
        Modifier.Vulnerability(type) in modifiers.values

    private fun roll(damage: Effect.DealDamage, multiplier: Int, extraD6: Int): Int {
        var total = Math.addExact(damage.strike.fixed ?: 0, damage.bonus)
        damage.strike.dice?.let { pool ->
            require(pool.count.value in 1..1000 && pool.sides.value > 1)
            repeat(pool.count.value * multiplier) {
                total = Math.addExact(total, damage.damageDiceRule.value(dice.checked(pool.sides)))
            }
        }
        repeat(extraD6 * multiplier) {
            total = Math.addExact(total, damage.damageDiceRule.value(dice.checked(DieSides(6))))
        }
        return total.coerceAtLeast(0)
    }

    private fun reduce(raw: Int, type: DamageType, mods: Collection<Modifier>): Int {
        if (Modifier.Immune(type) in mods) return 0
        val reduced = (raw - mods.filterIsInstance<Modifier.Reduction>().sumOf { it.amount.toLong() }).coerceAtLeast(0).toInt()
        return if (mods.filterIsInstance<Modifier.Threshold>().any { it.minimum > reduced }) 0 else reduced
    }
}
