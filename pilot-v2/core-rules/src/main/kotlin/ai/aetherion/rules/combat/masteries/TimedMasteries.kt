package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WeaponMastery

/** Source-relative turn ordinal, independent of round boundaries and initiative position. */
@JvmInline
value class MasteryTurn(val value: Int) {
    init {
        require(value >= 0)
    }

    internal fun next() = MasteryTurn(Math.incrementExact(value))
}

data class TimedMasteryEffect(val source: ActorId, val target: ActorId, val mastery: WeaponMastery, val expiresOn: MasteryTurn) {
    init {
        require(mastery in timedProperties && expiresOn.value > 0)
    }
}

data class TimedMasteries(
    val current: ActorId? = null,
    val turnsStarted: Map<ActorId, MasteryTurn> = emptyMap(),
    val effects: Set<TimedMasteryEffect> = emptySet(),
)

/** Caller validates weapon/training, hit, and damage (including temporary HP) before applying a rider. */
fun CombatState.applyTimedMastery(source: ActorId, target: ActorId, mastery: WeaponMastery): CombatState {
    require(source in fighters && target in fighters && mastery in timedProperties)
    val expires = timedMasteries.turnsStarted.getOrDefault(source, MasteryTurn(0)).next()
    val effect = TimedMasteryEffect(source, target, mastery, expires)
    val previous = timedMasteries.effects.filterNot { it.source == source && it.target == target && it.mastery == mastery }
    val next = copy(timedMasteries = timedMasteries.copy(effects = previous.toSet() + effect))
    val reduction = if (mastery == WeaponMastery.SLOW && !hasSlow(target)) SLOW_FEET else 0.0
    return next.reconcileSpeedReduction(this, target, reduction)
}

/** Applies only the mastery reduction; the existing condition rules still apply separately. */
fun CombatState.masteryAdjustedSpeed(actor: ActorId, speed: Double): Double {
    require(actor in fighters && speed.isFinite() && speed >= 0)
    return (speed - if (hasSlow(actor)) SLOW_FEET else 0.0).coerceAtLeast(0.0)
}

/** Advances the shared per-actor turn clock and expires mastery and spell effects before movement is renewed. */
internal fun CombatState.startMasteryTurn(actor: ActorId): CombatState {
    val timing = timedMasteries
    val started = timing.turnsStarted.getOrDefault(actor, MasteryTurn(0)).next()
    val remaining = timing.effects.filterNot { effect ->
        if (effect.mastery == WeaponMastery.VEX) {
            effect.source == timing.current &&
                effect.expiresOn.value <= timing.turnsStarted.getValue(effect.source).value
        } else {
            effect.source == actor && effect.expiresOn.value <= started.value
        }
    }.toSet()
    val riders = remainingSpellRiders(actor, started)
    return copy(
        timedMasteries = TimedMasteries(actor, timing.turnsStarted + (actor to started), remaining),
        spellRiders = riders,
    ).reconcileDefensiveActions(this)
}

internal fun CombatState.masteryAttackModifiers(trigger: Trigger): List<Modifier> = buildList {
    val effects = timedMasteries.effects
    if (effects.any { it.mastery == WeaponMastery.SAP && it.target == trigger.source }) add(Modifier.Disadvantage)
    if (effects.any { it.mastery == WeaponMastery.VEX && it.source == trigger.source && it.target == trigger.target }) {
        add(Modifier.Advantage)
    }
}

internal fun CombatState.consumeAttackMasteries(trigger: Trigger): CombatState {
    val remaining = timedMasteries.effects.filterNot {
        (it.mastery == WeaponMastery.SAP && it.target == trigger.source) ||
            (it.mastery == WeaponMastery.VEX && it.source == trigger.source && it.target == trigger.target)
    }.toSet()
    return copy(timedMasteries = timedMasteries.copy(effects = remaining))
}

private fun CombatState.remainingSpellRiders(actor: ActorId, started: MasteryTurn): Set<TimedSpellRider> =
    spellRiders.filterNot { it.clockActor == actor && it.expiresOn.value <= started.value }.toSet()

/**
 * Expires spell effects at a skipped initiative position without advancing other clocks or granting a turn.
 * Expired riders are removed and defensive effects reconciled. Returns the same state when no rider clocks on [actor].
 */
fun CombatState.skipSpellTurn(actor: ActorId): CombatState {
    if (spellRiders.none { it.clockActor == actor }) return this
    val started = timedMasteries.turnsStarted.getOrDefault(actor, MasteryTurn(0)).next()
    return copy(spellRiders = remainingSpellRiders(actor, started)).reconcileDefensiveActions(this)
}

private fun CombatState.hasSlow(actor: ActorId) = timedMasteries.effects.any { it.mastery == WeaponMastery.SLOW && it.target == actor }

internal val timedProperties = setOf(WeaponMastery.SAP, WeaponMastery.SLOW, WeaponMastery.VEX)
private const val SLOW_FEET = 10.0
