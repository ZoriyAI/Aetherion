package ai.aetherion.rules

import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.RollKind

internal class HealthEffects(private val damage: DamageRules) {
    fun resolve(state: CombatState, trigger: Trigger, op: Effect.Health): CombatState {
        val target = state.fighters.getValue(trigger.target)
        if (op is Effect.DealDamage) return hurt(state, trigger, target, op)
        if (op is Effect.ApplyCondition) {
            if (target.immuneTo(op.condition)) return state
            op.grappleRange?.let { range ->
                val grappler = state.fighters.getValue(trigger.source)
                require(trigger.source != trigger.target && !grappler.unableToAct)
                require(state.metric.feet(grappler.point, target.point) <= range.value)
            }
            val application = ConditionInstance(op.condition, trigger.source, Math.incrementExact(state.version), op.grappleRange)
            return state.replace(target.applyInstance(application))
        }
        return state.replace(alter(target, op))
    }

    private fun alter(target: Combatant, op: Effect.Health): Combatant = when (op) {
        is Effect.Heal -> {
            require(op.amount >= 0 && !target.death.dead)
            val hp = healedHp(target.actor.hp, target.actor.maxHp, op.amount).value
            target.update(hp = hp, track = if (hp > 0) DeathTrack() else target.death)
        }
        is Effect.GrantTempHp -> grantTempHp(target, op)
        is Effect.ModifyMaxHp -> {
            val maximum = Math.addExact(target.actor.maxHp.value, op.delta)
            target.update(maximum = maximum, hp = minOf(maximum, target.actor.hp.value))
        }
        else -> status(target, op)
    }

    private fun grantTempHp(target: Combatant, op: Effect.GrantTempHp): Combatant {
        require(op.amount >= 0 && !target.death.dead)
        return if (op.replace || target.actor.tempHp.value == 0) target.update(temp = op.amount) else target
    }

    private fun status(target: Combatant, op: Effect.Health): Combatant = when (op) {
        is Effect.RemoveCondition -> target.endInstance(op)
        is Effect.StartConcentration -> {
            require(!target.unableToAct && !target.isRaging)
            target.update(concentration = listOf(op.spell))
        }
        Effect.BreakConcentration -> target.update(concentration = emptyList())
        else -> error("Expected status change")
    }

    private fun hurt(state: CombatState, trigger: Trigger, target: Combatant, op: Effect.DealDamage): CombatState {
        val test = state.test?.takeIf { it.trigger == trigger }
        val attack = op.result == DamageBasis.ATTACK
        val half = op.result == DamageBasis.SAVE_FOR_HALF
        val sneak = checkedSneak(state, trigger, op)
        if (attack) {
            require(test?.kind == RollKind.ATTACK)
            if (!state.attackHits(test)) return state.copy(test = null, impact = null)
        }
        if (half) require(test?.kind == RollKind.SAVING_THROW)
        val (next, impact) = damage.apply(
            target,
            op.copy(
                bonus = Math.addExact(
                    op.bonus,
                    if (attack) state.fighters.getValue(trigger.source).rageDamageBonus(op.attackAbility, op.weaponOrUnarmed) else 0,
                ),
            ),
            attack && test?.critical == true,
            half && test?.success == true,
            sneak?.dice ?: 0,
        )
        return state.replace(next).copy(
            test = null,
            impact = impact,
            awaitingConcentration = trigger.takeIf { impact.concentrationDc != null },
            sneakAttackUsed = if (sneak == null) state.sneakAttackUsed else state.sneakAttackUsed + trigger.source,
        )
    }

    private fun checkedSneak(state: CombatState, trigger: Trigger, op: Effect.DealDamage): SneakAttack? = op.sneak?.also {
        require(op.result == DamageBasis.ATTACK && it.eligible(state, trigger))
    }
}

internal fun healedHp(current: HitPoints, maximum: HitPoints, amount: Int): HitPoints =
    HitPoints(minOf(maximum.value.toLong(), current.value.toLong() + amount).toInt())
