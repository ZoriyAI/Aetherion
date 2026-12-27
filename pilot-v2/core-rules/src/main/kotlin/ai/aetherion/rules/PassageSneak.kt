package ai.aetherion.rules

import ai.aetherion.domain.WeaponMastery

/** A committed opportunity hit; only data survives until the attacker decides on its extra damage. */
data class PassageSneak internal constructor(
    val trigger: Trigger,
    val sneak: SneakAttack,
    internal val damage: Effect.DealDamage,
    internal val mastery: WeaponMastery?,
    val needsWeaponHit: Boolean,
)

internal fun CombatEngine.passageDamage(
    state: CombatState,
    trigger: Trigger,
    damage: Effect.DealDamage,
    mastery: WeaponMastery?,
    onWeaponHit: ((CombatState, Trigger) -> CombatState)?,
): CombatState {
    val damaged = apply(state, trigger, damage)
    val impact = damaged.impact
    val mastered = if (mastery != null && impact != null && (mastery == WeaponMastery.SAP || impact.taken > 0)) {
        damaged.applyTimedMastery(trigger.source, trigger.target, mastery)
    } else {
        damaged
    }
    return if (impact != null && onWeaponHit != null) onWeaponHit(mastered, trigger) else mastered
}
