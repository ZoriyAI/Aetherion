package ai.aetherion.rules

import ai.aetherion.domain.RollKind

internal class HealthEffects(private val damage: DamageRules) {
    fun resolve(state: CombatState, trigger: Trigger, op: Effect.Health): CombatState {
        val target = state.fighters.getValue(trigger.target)
        if (op is Effect.DealDamage) return hurt(state, trigger, target, op)
        return state.replace(alter(target, op))
    }

    private fun alter(target: Combatant, op: Effect.Health): Combatant = when (op) {
        is Effect.Heal -> {
            require(op.amount >= 0 && !target.death.dead)
            val hp = minOf(target.actor.maxHp.value.toLong(), target.actor.hp.value.toLong() + op.amount).toInt()
            target.update(hp = hp, track = if (hp > 0) DeathTrack() else target.death)
        }
        is Effect.GrantTempHp -> {
            require(op.amount >= 0)
            if (op.replace || target.actor.tempHp.value == 0) target.update(temp = op.amount) else target
        }
        is Effect.ModifyMaxHp -> {
            val maximum = Math.addExact(target.actor.maxHp.value, op.delta)
            target.update(maximum = maximum, hp = minOf(maximum, target.actor.hp.value))
        }
        else -> status(target, op)
    }

    private fun status(target: Combatant, op: Effect.Health): Combatant = when (op) {
        is Effect.ApplyCondition -> {
            val next = target.copy(conditions = target.conditions + op.condition)
            if (next.unableToAct) next.update(concentration = emptyList()) else next
        }
        is Effect.RemoveCondition -> target.copy(conditions = target.conditions - op.condition)
        is Effect.StartConcentration -> {
            require(!target.unableToAct)
            target.update(concentration = listOf(op.spell))
        }
        Effect.BreakConcentration -> target.update(concentration = emptyList())
        else -> error("Expected status change")
    }

    private fun hurt(state: CombatState, trigger: Trigger, target: Combatant, op: Effect.DealDamage): CombatState {
        val test = state.test?.takeIf { it.trigger == trigger }
        val attack = op.result == DamageBasis.ATTACK
        val half = op.result == DamageBasis.SAVE_FOR_HALF
        if (attack) {
            require(test?.kind == RollKind.ATTACK)
            val ac = Math.addExact(target.armor(), requireNotNull(state.sight).defenseBonus)
            if (!test.success || (test.natural != 20 && test.total < ac)) return state.copy(test = null, impact = null)
        }
        if (half) require(test?.kind == RollKind.SAVING_THROW)
        val (next, impact) = damage.apply(target, op.strike, op.bonus, attack && test?.critical == true, half && test?.success == true)
        return state.replace(next).copy(
            test = null,
            impact = impact,
            awaitingConcentration = trigger.takeIf { impact.concentrationDc != null },
        )
    }
}
