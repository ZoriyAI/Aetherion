package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.RollKind

/** Save-specific condition handling and the resulting resistance decision. */
internal class CombatSavingThrows(private val rolls: CombatRolls) {
    fun resolve(state: CombatState, trigger: Trigger, check: Effect.SavingThrow, target: Combatant): CombatState {
        val save = savingThrow(state, trigger, check, target)
        val decision = if (!save.success && target.canResist) Math.incrementExact(state.version) else null
        val continued = if (check.rageEnemy && trigger.source != trigger.target) state.continueRage(trigger.source) else state
        return continued.copy(test = save, resistibleSaveVersion = decision)
    }

    private fun savingThrow(state: CombatState, trigger: Trigger, check: Effect.SavingThrow, target: Combatant): TestResult {
        if (target.failsPhysicalSave(check.ability)) {
            return TestResult(trigger, RollKind.SAVING_THROW, null, null, check.dc.value, false, automaticFailure = true)
        }
        val extra = modifiers(state, trigger, check, target)
        return rolls.test(trigger, RollKind.SAVING_THROW, check.bonus, check.dc.value, target, extra)
    }

    private fun modifiers(state: CombatState, trigger: Trigger, check: Effect.SavingThrow, target: Combatant): List<Modifier> = buildList {
        if (check.ability == SaveAbility.DEX && Condition.RESTRAINED in target.conditions) add(Modifier.Disadvantage)
        if (check.ability == SaveAbility.STR && target.isRaging) add(Modifier.Advantage)
        if (check.ability == SaveAbility.DEX && state.dexSaveAdvantage(trigger.target)) add(Modifier.Advantage)
    }

    private fun Combatant.failsPhysicalSave(ability: SaveAbility?): Boolean =
        ability in setOf(SaveAbility.STR, SaveAbility.DEX) && conditions.any { it in failedPhysical }

    private fun CombatState.dexSaveAdvantage(actor: ActorId): Boolean {
        val target = fighters.getValue(actor)
        return isDodging(actor) || target.dangerSense && !target.unableToAct
    }

    private companion object {
        val failedPhysical = setOf(Condition.STUNNED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
    }
}
