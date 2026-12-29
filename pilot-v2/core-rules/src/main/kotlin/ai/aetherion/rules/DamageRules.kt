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
)

internal class DamageRules(private val dice: DicePort) {
    fun apply(
        fighter: Combatant,
        damage: Effect.DealDamage,
        critical: Boolean,
        half: Boolean,
        sneakDice: Int = 0,
    ): Pair<Combatant, Impact> {
        val strike = damage.strike
        val value = roll(damage, critical, sneakDice)
        val raw = if (half) value / 2 else value
        val mods = fighter.modifiers.values
        val immune = fighter.body?.traits?.immuneDamage?.contains(strike.type) == true
        val reduced = if (immune) 0 else reduce(raw, strike.type, mods)
        val resisted = if (fighter.resists(strike.type)) reduced / 2 else reduced
        val taken = if (fighter.vulnerable(strike.type)) Math.multiplyExact(resisted, 2) else resisted
        val absorbed = minOf(taken, fighter.actor.tempHp.value)
        val remaining = taken - absorbed
        val current = fighter.actor.hp.value
        val track = atZero(fighter, remaining, taken, critical)
        val next = fighter.update(hp = (current - remaining).coerceAtLeast(0), temp = fighter.actor.tempHp.value - absorbed, track = track)
        val dc = if (taken > 0 && next.actor.activeConcentrations.isNotEmpty()) {
            DifficultyClass((taken / 2).coerceIn(10, 30))
        } else {
            null
        }
        return next to Impact(value, reduced, resisted, taken, absorbed, dc)
    }

    private fun Combatant.resists(type: DamageType): Boolean = rageResists(type) ||
        Condition.PETRIFIED in conditions ||
        body?.traits?.resistantDamage?.contains(type) == true ||
        Modifier.Resistance(type) in modifiers.values

    private fun Combatant.vulnerable(type: DamageType): Boolean = body?.traits?.vulnerableDamage?.contains(type) == true ||
        Modifier.Vulnerability(type) in modifiers.values

    private fun roll(damage: Effect.DealDamage, critical: Boolean, sneakDice: Int): Int {
        require(sneakDice in 0..10)
        var total = Math.addExact(damage.strike.fixed ?: 0, damage.bonus)
        damage.strike.dice?.let { pool ->
            require(pool.count.value in 1..1000 && pool.sides.value > 1)
            repeat(pool.count.value * if (critical) 2 else 1) {
                total = Math.addExact(total, damage.damageDiceRule.value(dice.checked(pool.sides)))
            }
        }
        repeat(sneakDice * if (critical) 2 else 1) {
            total = Math.addExact(total, damage.damageDiceRule.value(dice.checked(DieSides(6))))
        }
        return total.coerceAtLeast(0)
    }

    private fun reduce(raw: Int, type: DamageType, mods: Collection<Modifier>): Int {
        if (Modifier.Immune(type) in mods) return 0
        val reduced = (raw - mods.filterIsInstance<Modifier.Reduction>().sumOf { it.amount.toLong() }).coerceAtLeast(0).toInt()
        return if (mods.filterIsInstance<Modifier.Threshold>().any { it.minimum > reduced }) 0 else reduced
    }

    private fun atZero(fighter: Combatant, remaining: Int, taken: Int, critical: Boolean): DeathTrack {
        if (remaining - fighter.actor.hp.value >= fighter.actor.maxHp.value) return DeathTrack(dead = true)
        if (fighter.actor.hp.value > 0 || taken == 0 || fighter.death.dead) return fighter.death
        return fighter.death.failed(if (critical) 2 else 1)
    }
}

internal fun DeathTrack.failed(count: Int) =
    if (failures + count >= 3) DeathTrack(dead = true) else copy(failures = failures + count, stable = false)

internal fun Combatant.deathSave(result: TestResult): Combatant {
    require(!death.dead && !death.stable && actor.hp.value == 0)
    return when {
        result.success && result.natural == 20 -> update(hp = 1, track = DeathTrack())
        result.natural == 1 -> update(track = death.failed(2))
        !result.success -> update(track = death.failed(1))
        death.successes == 2 -> copy(death = DeathTrack(stable = true))
        else -> copy(death = death.copy(successes = death.successes + 1))
    }
}
