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
                    state.abilityConditions(source) + check.socialModifiers(source, target) + check.situational,
                ),
            )
            is Effect.SavingThrow -> {
                val save = savingThrow(state, trigger, check, target)
                val decision = if (!save.success && target.canResist) Math.incrementExact(state.version) else null
                state.copy(test = save, resistibleSaveVersion = decision)
            }
            is Effect.ContestedCheck -> contest(state, trigger, check, source, target)
            is Effect.DeathSave -> death(state, trigger, check, target)
        }
    }

    private fun Effect.AbilityCheck.socialModifiers(source: Combatant, target: Combatant): List<Modifier> {
        val charmer = social && target.instancesOf(Condition.CHARMED).any { it.source == source.actor.id }
        return if (charmer) listOf(Modifier.Advantage) else emptyList()
    }

    private fun savingThrow(state: CombatState, trigger: Trigger, check: Effect.SavingThrow, target: Combatant): TestResult {
        val physical = check.ability == SaveAbility.STR || check.ability == SaveAbility.DEX
        if (physical && target.conditions.any { it in failedPhysical }) {
            return TestResult(trigger, RollKind.SAVING_THROW, null, null, check.dc.value, false, automaticFailure = true)
        }
        val restrained = check.ability == SaveAbility.DEX && Condition.RESTRAINED in target.conditions
        val extra = buildList {
            if (restrained) add(Modifier.Disadvantage)
            if (check.ability == SaveAbility.DEX && state.dexSaveAdvantage(trigger.target)) add(Modifier.Advantage)
        }
        return rolls.test(trigger, RollKind.SAVING_THROW, check.bonus, check.dc.value, target, extra)
    }

    private fun attack(state: CombatState, trigger: Trigger, op: Effect.AttackRoll, source: Combatant, target: Combatant): CombatState {
        require(!source.unableToAct && source.canStrike(trigger.target) && op.path.directPath)
        val against = Math.addExact(target.armor(), op.path.defenseBonus)
        val effects = attackModifiers(source, target, op.path, state.metric) + state.dodgeAttackModifiers(trigger, op.path) +
            state.fear(source, trigger.target, op.path) +
            state.rangedAttackModifiers(trigger, op)
        val result = rolls.test(trigger, RollKind.ATTACK, op.bonus, against, source, effects + state.masteryAttackModifiers(trigger))
        return state.consumeAttackMasteries(trigger).copy(test = result, sight = op.path)
    }

    /** An explicit opposed test only. Grapple and Shove use a target save. Ties keep the status quo. */
    private fun contest(
        state: CombatState,
        trigger: Trigger,
        op: Effect.ContestedCheck,
        source: Combatant,
        target: Combatant,
    ): CombatState {
        val defense = rolls.test(trigger, RollKind.ABILITY_CHECK, op.defender, null, target, state.abilityConditions(target))
        val targetNumber = defense.total?.let { if (it == Int.MAX_VALUE) null else it + 1 }
        val rolled = rolls.test(
            trigger,
            RollKind.ABILITY_CHECK,
            op.challenger,
            targetNumber,
            source,
            state.abilityConditions(source),
        )
        val result = if (defense.total == Int.MAX_VALUE) rolled.copy(success = false) else rolled
        return state.copy(test = result)
    }

    private fun death(state: CombatState, trigger: Trigger, op: Effect.DeathSave, target: Combatant): CombatState {
        require(trigger.source == trigger.target && !target.death.dead && !target.death.stable && target.actor.hp.value == 0)
        val dc = requireNotNull(RollDifficulty.resolve(RollKind.DEATH_SAVE).dc)
        val rolled = rolls.test(trigger, RollKind.DEATH_SAVE, op.bonus, dc.value, target)
        val result = if (rolled.automaticFailure) {
            rolled
        } else {
            rolled.copy(
                success = when (rolled.natural) {
                    1 -> false
                    20 -> true
                    else -> rolled.success
                },
            )
        }
        return state.replace(target.deathSave(result)).copy(test = result)
    }
}

private fun CombatState.dexSaveAdvantage(actor: ai.aetherion.domain.ActorId): Boolean {
    val target = fighters.getValue(actor)
    return isDodging(actor) || target.dangerSense && !target.unableToAct
}

internal fun CombatState.abilityConditions(unit: Combatant): List<Modifier> = buildList {
    if (unit.affectedByPoison) add(Modifier.Disadvantage)
    addAll(fear(unit))
}

private val failedPhysical = setOf(Condition.STUNNED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)

/** Rechecks the confirmed roll against current armor after defensive reactions. */
internal fun CombatState.attackHits(result: TestResult): Boolean {
    val target = fighters.getValue(result.trigger.target)
    val path = sight ?: return false
    val ac = Math.addExact(target.armor(), path.defenseBonus)
    return result.success && (result.natural == 20 || requireNotNull(result.total) >= ac)
}
