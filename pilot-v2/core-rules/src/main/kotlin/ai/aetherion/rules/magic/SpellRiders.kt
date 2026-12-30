package ai.aetherion.rules

import ai.aetherion.domain.ActorId

/** Hit riders from SRD 5.2.1 pp157,162; spell admission, payment, rolls and damage belong to the caller. */
enum class SpellRider {
    RAY_OF_FROST,
    SHOCKING_GRASP,
}

private fun SpellRider.clockActor(source: ActorId, target: ActorId): ActorId = when (this) {
    SpellRider.RAY_OF_FROST -> source
    SpellRider.SHOCKING_GRASP -> target
}

/**
 * One source's hit effect, retained in [CombatState] independently of identical effects from other casters.
 * [expiresOn] uses the existing [TimedMasteries.turnsStarted] clock: caster for frost, target for grasp.
 * Identical effects never stack, but every source retains its own expiry. No reaction resource is consumed.
 */
data class TimedSpellRider(val source: ActorId, val target: ActorId, val rider: SpellRider, val expiresOn: MasteryTurn) {
    init {
        require(expiresOn.value > 0)
    }

    internal val clockActor get() = rider.clockActor(source, target)
}

/**
 * Applies an already-confirmed spell hit without charging an action, rolling dice or requiring damage taken.
 * Frost reduces Speed once by 10 feet, independently of Slow mastery, and shares [walkingSpeed] and Dash reconciliation.
 * Grasp forbids only Opportunity Attacks; [Combatant.canReact] and other reaction windows remain available.
 * [TurnOrder.startTurn] expires the effect at its caster's next start (frost) or target's next start (grasp).
 */
fun CombatState.applySpellRider(source: ActorId, target: ActorId, rider: SpellRider): CombatState {
    require(source in fighters && target in fighters)
    val clockActor = rider.clockActor(source, target)
    val expires = timedMasteries.turnsStarted.getOrDefault(clockActor, MasteryTurn(0)).next()
    val effect = TimedSpellRider(source, target, rider, expires)
    val previous = spellRiders.filterNot { it.source == source && it.target == target && it.rider == rider }.toSet()
    val next = copy(spellRiders = previous + effect)
    val reduction = if (rider == SpellRider.RAY_OF_FROST && !hasFrost(target)) FROST_FEET else 0.0
    return next.reconcileSpeedReduction(this, target, reduction)
}

/**
 * Resource/incapacity and spell-rider admission for an Opportunity Attack; reach, sight and target checks remain in [MeleeOption].
 * Ordinary reactions deliberately use [Combatant.canReact] instead, preserving SRD 2024 Shocking Grasp's narrower restriction.
 */
fun CombatState.canMakeOpportunityAttack(actor: ActorId): Boolean {
    val unit = fighters.getValue(actor)
    return unit.canReact() && spellRiders.none { it.target == actor && it.rider == SpellRider.SHOCKING_GRASP }
}

/** Spell-only Speed adjustment, composed with mastery and conditions by [walkingSpeed]. */
internal fun CombatState.spellAdjustedSpeed(actor: ActorId, speed: Double): Double =
    (speed - if (hasFrost(actor)) FROST_FEET else 0.0).coerceAtLeast(0.0)

private fun CombatState.hasFrost(actor: ActorId) = spellRiders.any { it.target == actor && it.rider == SpellRider.RAY_OF_FROST }

private const val FROST_FEET = 10.0
