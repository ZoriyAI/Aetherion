package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DifficultyClass

/**
 * Admits the SRD 5.2.1 p18 Help action for a living unstable creature at zero HP.
 * Uses the established contact policy: five feet under the scene metric and an explicitly clear path.
 * Neither proficiency nor a medical item is required. Unknown contact, interrupted turns and self-help fail before payment.
 */
fun CombatState.canHelpStabilize(helper: ActorId, target: ActorId): Boolean {
    val recipient = fighters[target] ?: return false
    return helper != target &&
        canTakeNonMagicAction(helper) &&
        recipient.actor.hp.value == 0 &&
        !recipient.death.dead &&
        !recipient.death.stable &&
        hasContact(helper, target)
}

/**
 * Pays one non-Magic action and resolves the fixed Wisdom (Medicine) DC 10 check, including an untrained attempt.
 * The trusted sheet adapter supplies [medicineBonus] and [situational] through the existing skill bonus policy;
 * [CombatChecks] applies current conditions and sampled dice. Failure still spends the action.
 * [CombatantHealth] alone changes the death track on success, keeping HP and condition provenance intact.
 * The returned [CombatState.test] retains the helper, recipient and turn identities for campaign logs and replay.
 */
fun CombatEngine.helpStabilize(
    state: CombatState,
    trigger: Trigger,
    medicineBonus: Int,
    situational: List<Modifier> = emptyList(),
): CombatState {
    require(state.canHelpStabilize(trigger.source, trigger.target))
    val paid = spendNonMagicAction(state, trigger).copy(test = null, impact = null)
    val check = Effect.AbilityCheck(medicineBonus, DifficultyClass(10), situational = situational, ability = CheckAbility.WIS)
    val checked = apply(paid, trigger, check)
    val result = requireNotNull(checked.test)
    if (!result.success) return checked
    val recipient = checked.fighters.getValue(trigger.target)
    return checked.replace(recipient.changeHealth(HealthChange.Stabilize(result)))
}
