package ai.aetherion.rules

import ai.aetherion.domain.RollKind

/** Joins trusted [Effect.Check] metadata to current combat conditions; [CombatRolls] owns the actual dice sequence. */
internal class CombatChecks(private val rolls: CombatRolls) {
    private val saves = CombatSavingThrows(rolls)

    /**
     * Records a resolved test for actors already present in [state]. Action admission and payment belong to the caller.
     * Attack damage remains a separate [Effect.DealDamage] with the same [trigger], so defensive reactions can intervene.
     */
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
                    state.abilityConditions(source) + check.socialModifiers(source, target) + check.situational +
                        source.rageCheckModifiers(check.ability),
                ),
            )
            is Effect.SavingThrow -> saves.resolve(state, trigger, check, target)
            is Effect.ContestedCheck -> contest(state, trigger, check, source, target)
            is Effect.DeathSave -> death(state, trigger, check, target)
        }
    }

    private fun Effect.AbilityCheck.socialModifiers(source: Combatant, target: Combatant): List<Modifier> {
        val charmer = social && target.instancesOf(Condition.CHARMED).any { it.source == source.actor.id }
        return if (charmer) listOf(Modifier.Advantage) else emptyList()
    }

    private fun attack(state: CombatState, trigger: Trigger, op: Effect.AttackRoll, source: Combatant, target: Combatant): CombatState {
        require(!source.unableToAct && source.canStrike(trigger.target) && op.path.directPath)
        val prepared = state.recordRecklessAttack(trigger.source, op.reckless, op.firstHitEnabled)
        val against = Math.addExact(target.armor(), op.path.defenseBonus)
        val effects = attackModifiers(source, target, op.path, state.metric) + state.dodgeAttackModifiers(trigger, op.path) +
            state.fear(source, trigger.target, op.path) +
            state.rangedAttackModifiers(trigger, op) + prepared.recklessAttackModifiers(trigger, op.attackAbility)
        val result = rolls.test(
            trigger,
            RollKind.ATTACK,
            op.bonus,
            against,
            source,
            effects + state.masteryAttackModifiers(trigger) + state.attackHelpModifiers(trigger),
            FighterChampion.criticalMinimum(source, op.weaponOrUnarmed),
        ).copy(physicalAbility = op.attackAbility.takeIf { op.weaponOrUnarmed })
        val continued = if (op.rageEnemy && trigger.source != trigger.target) prepared.continueRage(trigger.source) else prepared
        return continued.consumeAttackMasteries(trigger).consumeAttackHelp(trigger).copy(test = result, sight = op.path)
    }

    /** An explicit opposed test only. Grapple and Shove use a target save. Ties keep the status quo. */
    private fun contest(
        state: CombatState,
        trigger: Trigger,
        op: Effect.ContestedCheck,
        source: Combatant,
        target: Combatant,
    ): CombatState {
        val defense = rolls.test(
            trigger,
            RollKind.ABILITY_CHECK,
            op.defender,
            null,
            target,
            state.abilityConditions(target) + target.rageCheckModifiers(op.defenderAbility),
        )
        val targetNumber = defense.total?.let { if (it == Int.MAX_VALUE) null else it + 1 }
        val rolled = rolls.test(
            trigger,
            RollKind.ABILITY_CHECK,
            op.challenger,
            targetNumber,
            source,
            state.abilityConditions(source) + source.rageCheckModifiers(op.challengerAbility),
        )
        val result = if (defense.total == Int.MAX_VALUE) rolled.copy(success = false) else rolled
        return state.copy(test = result)
    }

    /** Binds a single adjudicated self-owned save to [CombatantHealth], which owns HP and the death-track transition. */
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
        return state.replace(target.changeHealth(HealthChange.DeathSave(result))).copy(test = result)
    }
}

/** Collects current poison and fear penalties without granting a skill, knowledge or an opportunity to act. */
internal fun CombatState.abilityConditions(unit: Combatant): List<Modifier> = buildList {
    if (unit.affectedByPoison) add(Modifier.Disadvantage)
    addAll(fear(unit))
}

/**
 * Rechecks a confirmed hit against current armor without rerolling after a defensive reaction.
 * [TestResult.automaticHit] survives that recheck; [Modifier.CriticalOnHit] alone does not bypass increased armor.
 */
internal fun CombatState.attackHits(result: TestResult): Boolean {
    val target = fighters.getValue(result.trigger.target)
    val path = sight ?: return false
    val ac = Math.addExact(target.armor(), path.defenseBonus)
    return result.success && (result.automaticHit || result.natural == 20 || requireNotNull(result.total) >= ac)
}
