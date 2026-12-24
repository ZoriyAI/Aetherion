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
                    source.modifiers,
                    source.abilityConditions(),
                ),
            )
            is Effect.SavingThrow -> state.copy(
                test = rolls.test(
                    trigger,
                    RollKind.SAVING_THROW,
                    check.bonus,
                    check.dc.value,
                    target.modifiers,
                ),
            )
            is Effect.ContestedCheck -> contest(state, trigger, check, source, target)
            is Effect.DeathSave -> death(state, trigger, check, target)
        }
    }

    private fun attack(state: CombatState, trigger: Trigger, op: Effect.AttackRoll, source: Combatant, target: Combatant): CombatState {
        require(!source.unableToAct && op.path.directPath)
        val against = Math.addExact(target.armor(), op.path.defenseBonus)
        val effects = attackModifiers(source, target, op.path, state.metric)
        val result = rolls.test(trigger, RollKind.ATTACK, op.bonus, against, source.modifiers, effects)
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
        val defense = rolls.test(trigger, RollKind.ABILITY_CHECK, op.defender, 0, target.modifiers, target.abilityConditions())
        val result = rolls.test(
            trigger,
            RollKind.ABILITY_CHECK,
            op.challenger,
            Math.addExact(defense.total, 1),
            source.modifiers,
            source.abilityConditions(),
        )
        return state.copy(test = result)
    }

    private fun death(state: CombatState, trigger: Trigger, op: Effect.DeathSave, target: Combatant): CombatState {
        require(trigger.source == trigger.target && !target.death.dead && !target.death.stable && target.actor.hp.value == 0)
        val dc = requireNotNull(RollDifficulty.resolve(RollKind.DEATH_SAVE).dc)
        val rolled = rolls.test(trigger, RollKind.DEATH_SAVE, op.bonus, dc.value, target.modifiers)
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

internal fun Combatant.abilityConditions(): List<Modifier> =
    if (Condition.POISONED in conditions) listOf(Modifier.Disadvantage) else emptyList()
