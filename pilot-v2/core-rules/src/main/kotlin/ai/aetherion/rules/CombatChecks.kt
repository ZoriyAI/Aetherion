package ai.aetherion.rules

import ai.aetherion.domain.RollKind

internal class CombatChecks(private val rolls: CombatRolls) {
    fun resolve(state: CombatState, trigger: Trigger, check: Effect.Check): CombatState {
        val source = state.fighters.getValue(trigger.source)
        val target = state.fighters.getValue(trigger.target)
        return when (check) {
            is Effect.AttackRoll -> attack(state, trigger, check, source, target)
            is Effect.AbilityCheck -> state.copy(
                test = rolls.test(
                    trigger,
                    RollKind.ABILITY_CHECK,
                    check.bonus,
                    check.dc.value,
                    source,
                    state.abilityConditions(source),
                ),
            )
            is Effect.SavingThrow -> state.copy(
                test = savingThrow(trigger, check, target),
            )
            is Effect.ContestedCheck -> contest(state, trigger, check, source, target)
            is Effect.DeathSave -> death(state, trigger, check, target)
        }
    }

    private fun savingThrow(trigger: Trigger, check: Effect.SavingThrow, target: Combatant): TestResult {
        val physical = check.ability == SaveAbility.STR || check.ability == SaveAbility.DEX
        if (physical && target.conditions.any { it in failedPhysical }) {
            return TestResult(trigger, RollKind.SAVING_THROW, null, null, check.dc.value, false, automaticFailure = true)
        }
        val restrained = check.ability == SaveAbility.DEX && Condition.RESTRAINED in target.conditions
        val extra = if (restrained) listOf(Modifier.Disadvantage) else emptyList()
        return rolls.test(trigger, RollKind.SAVING_THROW, check.bonus, check.dc.value, target, extra)
    }

    private fun attack(state: CombatState, trigger: Trigger, op: Effect.AttackRoll, source: Combatant, target: Combatant): CombatState {
        require(!source.unableToAct && source.canStrike(trigger.target) && op.path.directPath)
        val against = Math.addExact(target.armor(), op.path.defenseBonus)
        val effects = attackModifiers(source, target, op.path, state.metric) + state.fear(source, trigger.target, op.path)
        val result = rolls.test(trigger, RollKind.ATTACK, op.bonus, against, source, effects)
        return state.copy(test = result, sight = op.path)
    }

    /** An explicit opposed test only. Grapple and Shove use a target save. Ties keep the status quo. */
    private fun contest(
        state: CombatState,
        trigger: Trigger,
        op: Effect.ContestedCheck,
        source: Combatant,
        target: Combatant,
    ): CombatState {
        val defense = rolls.test(trigger, RollKind.ABILITY_CHECK, op.defender, 0, target, state.abilityConditions(target))
        val result = rolls.test(
            trigger,
            RollKind.ABILITY_CHECK,
            op.challenger,
            Math.addExact(requireNotNull(defense.total), 1),
            source,
            state.abilityConditions(source),
        )
        return state.copy(test = result)
    }

    private fun death(state: CombatState, trigger: Trigger, op: Effect.DeathSave, target: Combatant): CombatState {
        require(trigger.source == trigger.target && !target.death.dead && !target.death.stable && target.actor.hp.value == 0)
        val dc = requireNotNull(RollDifficulty.resolve(RollKind.DEATH_SAVE).dc)
        val rolled = rolls.test(trigger, RollKind.DEATH_SAVE, op.bonus, dc.value, target)
        val autoFail = Modifier.AutoFail in target.modifiers.values
        val result = rolled.copy(
            success = when {
                autoFail -> false
                rolled.natural == 1 -> false
                rolled.natural == 20 -> true
                else -> rolled.success
            },
        )
        return state.replace(target.deathSave(result)).copy(test = result)
    }
}

internal fun CombatState.abilityConditions(unit: Combatant): List<Modifier> = buildList {
    if (Condition.POISONED in unit.conditions) add(Modifier.Disadvantage)
    addAll(fear(unit))
}

private val failedPhysical = setOf(Condition.STUNNED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
