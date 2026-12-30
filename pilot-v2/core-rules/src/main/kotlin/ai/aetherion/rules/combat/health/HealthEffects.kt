package ai.aetherion.rules

import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.RollKind

/** Routes admitted health effects; [CombatantHealth] owns vitality while this class retains effect and damage-test timing. */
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
        is Effect.Heal -> target.changeHealth(HealthChange.Heal(op.amount))
        is Effect.GrantTempHp -> target.changeHealth(HealthChange.Temporary(op.amount, op.replace))
        is Effect.ModifyMaxHp -> target.changeHealth(HealthChange.Maximum(op.delta))
        else -> status(target, op)
    }

    private fun status(target: Combatant, op: Effect.Health): Combatant = when (op) {
        is Effect.RemoveCondition -> target.endInstance(op)
        is Effect.StartConcentration -> {
            require(!target.unableToAct && !target.isRaging)
            target.changeConcentration(listOf(op.spell))
        }
        Effect.BreakConcentration -> target.changeConcentration(emptyList())
        else -> error("Expected status change")
    }

    private fun hurt(state: CombatState, trigger: Trigger, target: Combatant, op: Effect.DealDamage): CombatState {
        val test = state.test?.takeIf { it.trigger == trigger }
        val attack = op.result == DamageBasis.ATTACK
        val missedAttack = op.result == DamageBasis.MISSED_ATTACK_FOR_HALF
        val half = op.result == DamageBasis.SAVE_FOR_HALF
        val sneak = checkedSneak(state, trigger, op)
        if (!state.hasDamageResult(op.result, test)) return state.copy(test = null, impact = null)
        val rider = if (attack) state.firstHitDice(trigger.source, requireNotNull(test), op) else 0
        val (next, impact) = damage.apply(
            target,
            op.withAttackModifiers(state, trigger),
            attack && test?.critical == true,
            missedAttack || half && test?.success == true,
            sneak?.dice ?: 0,
            rider,
        )
        return state.replace(next).copy(
            test = null,
            impact = impact,
            awaitingConcentration = trigger.takeIf { impact.concentrationDc != null },
            sneakAttackUsed = if (sneak == null) state.sneakAttackUsed else state.sneakAttackUsed + trigger.source,
            recklessAttacks = if (rider == 0) state.recklessAttacks else state.recklessAttacks.spendFirstHit(trigger.source),
        )
    }

    /** Flat rage damage is applied once; the attack's dice multiplier never doubles it. */
    private fun Effect.DealDamage.withAttackModifiers(state: CombatState, trigger: Trigger): Effect.DealDamage {
        if (result != DamageBasis.ATTACK) return this
        val extra = state.fighters.getValue(trigger.source).rageDamageBonus(attackAbility, weaponOrUnarmed)
        return copy(bonus = Math.addExact(bonus, extra))
    }

    private fun checkedSneak(state: CombatState, trigger: Trigger, op: Effect.DealDamage): SneakAttack? = op.sneak?.also {
        require(op.result == DamageBasis.ATTACK && it.eligible(state, trigger))
    }

    /** Rejects missing or mixed test provenance before damage dice; an ordinary miss alone is a valid no-damage outcome. */
    private fun CombatState.hasDamageResult(basis: DamageBasis, test: TestResult?): Boolean = when (basis) {
        DamageBasis.DIRECT -> true
        DamageBasis.ATTACK -> {
            require(test?.kind == RollKind.ATTACK)
            attackHits(test)
        }
        DamageBasis.MISSED_ATTACK_FOR_HALF -> {
            require(test?.kind == RollKind.ATTACK && !attackHits(test))
            true
        }
        DamageBasis.SAVE_FOR_HALF -> {
            require(test?.kind == RollKind.SAVING_THROW)
            true
        }
    }
}

/**
 * Shared additive-healing arithmetic for combat, Hit Dice and peaceful aftercare. Callers own admission
 * and death eligibility. Wide arithmetic prevents overflow before capping at the existing maximum;
 * this function returns a value and never writes a snapshot or grants a second healing application.
 */
fun healedHp(current: HitPoints, maximum: HitPoints, amount: Int): HitPoints {
    require(amount >= 0 && current.value <= maximum.value)
    return HitPoints(minOf(maximum.value.toLong(), current.value.toLong() + amount).toInt())
}
