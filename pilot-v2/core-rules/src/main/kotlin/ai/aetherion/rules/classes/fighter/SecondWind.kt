package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.RollKind

data class WindHealing(val state: CombatState, val face: Int, val healed: Int)

data class MindCheck(val actor: Combatant, val face: Int, val total: Int, val success: Boolean)

/** SRD 5.2.1 pp. 47–48. Supply the granted Fighter level, never the combined character level. */
class SecondWind(private val level: CharacterLevel) {
    val maximum = when (level.value) {
        in 1..3 -> 2
        in 4..9 -> 3
        else -> 4
    }

    private val pool = Resource(Pool.SECOND_WIND)
    private val bonus = Resource(Pool.BONUS_ACTION)
    private val d10 = DieSides(10)

    fun uses(actor: Combatant): Counter {
        val stored = actor.resources[pool] ?: return Counter(maximum, maximum)
        require(stored.maximum == maximum)
        return stored
    }

    fun canHeal(actor: Combatant, inCombat: Boolean): Boolean = available(actor) &&
        (!inCombat || (actor.resources[bonus]?.left ?: 0) > 0)

    fun canThink(actor: Combatant): Boolean = level.value >= 2 && available(actor)

    private fun available(actor: Combatant) = !actor.death.dead && !actor.unableToAct && uses(actor).left > 0

    /** A missing counter means full stock on an untouched historical sheet. Only a real spend materialises it. */
    private fun spend(actor: Combatant): Combatant {
        val initial = actor.copy(resources = actor.resources + (pool to uses(actor)))
        return initial.adjust(pool, 1, true)
    }

    fun heal(engine: CombatEngine, state: CombatState, trigger: Trigger, inCombat: Boolean): WindHealing {
        require(trigger.source == trigger.target && state.window == null && state.awaitingConcentration == null)
        val actor = state.fighters.getValue(trigger.source)
        require(canHeal(actor, inCombat))
        val charged = spend(actor)
        val paid = state.replace(if (inCombat) charged.adjust(bonus, 1, true) else charged)
        val face = engine.rollHealing(DiceCount(1), d10).single()
        val result = engine.apply(paid, trigger, Effect.Heal(face + level.value))
        val healed = result.fighters.getValue(trigger.source).actor.hp.value - actor.actor.hp.value
        return WindHealing(result, face, healed)
    }

    /** Preserve the committed ability check; automatic failures and other d20 Tests cannot be improved. */
    fun tacticalMind(actor: Combatant, failed: TestResult, dice: DicePort): MindCheck {
        require(failed.kind == RollKind.ABILITY_CHECK && failed.trigger.source == actor.actor.id)
        require(!failed.success && !failed.automaticFailure && failed.natural != null)
        return tacticalMind(actor, requireNotNull(failed.total), requireNotNull(failed.targetNumber), dice)
    }

    /** Called only at the owner's unresolved failed ability check. No healing, Bonus Action or level bonus. */
    fun tacticalMind(actor: Combatant, failedTotal: Int, dc: Int, dice: DicePort): MindCheck {
        require(canThink(actor) && failedTotal < dc)
        val face = dice.checked(d10)
        val total = Math.addExact(failedTotal, face)
        val success = total >= dc
        return MindCheck(if (success) spend(actor) else actor, face, total, success)
    }
}
