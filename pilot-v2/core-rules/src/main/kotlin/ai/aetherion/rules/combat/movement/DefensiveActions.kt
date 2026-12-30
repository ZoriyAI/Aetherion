package ai.aetherion.rules

import ai.aetherion.domain.ActorId

/** The turn's spent movement survives a Speed reduction that floors the remaining movement at zero. */
data class TurnMovement(val baseSpeed: Double, val dashes: Int = 0, val spent: Double = 0.0, val jumpMultiplier: Int = 1) {
    init {
        require(baseSpeed.isFinite() && baseSpeed >= 0 && dashes >= 0 && spent.isFinite() && spent >= 0)
        require(jumpMultiplier in 1..2)
    }
}

/** Dodge records the armor-adjusted base Speed; walking movement belongs only to the current turn. */
data class DefensiveActions(val dodges: Map<ActorId, Double> = emptyMap(), val movement: Map<ActorId, TurnMovement> = emptyMap()) {
    init {
        require(dodges.values.all { it.isFinite() && it >= 0 } && movement.size <= 1)
    }
}

/** Armor is adjusted by the caller. Spell riders, mastery, Exhaustion and conditions share this Speed authority. */
fun CombatState.walkingSpeed(actor: ActorId, baseSpeed: Double): Double {
    require(actor in fighters && baseSpeed.isFinite() && baseSpeed >= 0)
    val unit = fighters.getValue(actor)
    val reduced = spellAdjustedSpeed(actor, masteryAdjustedSpeed(actor, baseSpeed))
    return if (unit.death.dead || unit.immobile) 0.0 else unit.effectiveSpeed(reduced)
}

fun CombatState.isDodging(actor: ActorId): Boolean {
    require(actor in fighters)
    val baseSpeed = defensiveActions.dodges[actor] ?: return false
    return !fighters.getValue(actor).unableToAct && walkingSpeed(actor, baseSpeed) > 0
}

fun CombatEngine.dodge(state: CombatState, trigger: Trigger, baseSpeed: Double): CombatState {
    state.requireDefensiveAction(trigger, baseSpeed)
    return spendNonMagicAction(state, trigger).grantDodge(trigger.source, baseSpeed)
}

internal fun CombatState.grantDodge(actor: ActorId, baseSpeed: Double): CombatState {
    val dodges = if (walkingSpeed(actor, baseSpeed) > 0) {
        defensiveActions.dodges + (actor to baseSpeed)
    } else {
        defensiveActions.dodges - actor
    }
    return copy(defensiveActions = defensiveActions.copy(dodges = dodges))
}

fun CombatEngine.dash(state: CombatState, trigger: Trigger, baseSpeed: Double): CombatState {
    state.requireDefensiveAction(trigger, baseSpeed)
    return spendNonMagicAction(state, trigger).grantDash(trigger.source, baseSpeed)
}

internal fun CombatState.grantDash(actor: ActorId, baseSpeed: Double): CombatState {
    val unit = fighters.getValue(actor)
    val speed = walkingSpeed(actor, baseSpeed)
    val before = defensiveActions.movement[actor] ?: TurnMovement(baseSpeed, spent = (speed - unit.movementLeft).coerceAtLeast(0.0))
    val allowance = before.copy(baseSpeed = baseSpeed, dashes = Math.incrementExact(before.dashes))
    val left = movementRemaining(speed, allowance)
    return copy(
        fighters = fighters + (actor to unit.copy(movementLeft = left)),
        defensiveActions = defensiveActions.copy(movement = mapOf(actor to allowance)),
    )
}

/** Use for non-positional movement costs such as standing up; actual walking also tracks its cost. */
fun CombatState.payMovement(actor: ActorId, cost: Double): CombatState {
    require(actor in fighters && cost.isFinite() && cost >= 0)
    val unit = fighters.getValue(actor)
    require(cost <= unit.movementLeft)
    return replace(unit.copy(movementLeft = unit.movementLeft - cost))
}

internal fun CombatState.startDefensiveTurn(actor: ActorId, baseSpeed: Double): CombatState = copy(
    defensiveActions = defensiveActions.copy(dodges = defensiveActions.dodges - actor, movement = mapOf(actor to TurnMovement(baseSpeed))),
)

/**
 * Reconciles an applied Speed reduction through the tracked turn allowance, including every paid Dash and spent foot.
 * Older/unstarted snapshots lack that allowance; retain their existing movement less the newly active reduction.
 * Repeated identical effects pass zero reduction and cannot recharge or charge movement a second time.
 */
internal fun CombatState.reconcileSpeedReduction(previous: CombatState, actor: ActorId, reduction: Double): CombatState {
    val unit = fighters.getValue(actor)
    val adjusted = if (actor in defensiveActions.movement || reduction == 0.0) {
        this
    } else {
        copy(fighters = fighters + (actor to unit.copy(movementLeft = (unit.movementLeft - reduction).coerceAtLeast(0.0))))
    }
    return adjusted.reconcileDefensiveActions(previous)
}

internal fun CombatState.reconcileDefensiveActions(previous: CombatState): CombatState {
    var next = this
    val movement = defensiveActions.movement.mapValues { (actor, allowance) ->
        val before = previous.defensiveActions.movement[actor] ?: allowance
        val oldSpeed = previous.walkingSpeed(actor, before.baseSpeed)
        val speed = walkingSpeed(actor, allowance.baseSpeed)
        val oldLeft = previous.fighters.getValue(actor).movementLeft
        val unit = fighters.getValue(actor)
        val adjusted = if (speed == oldSpeed) {
            allowance.copy(spent = allowance.spent + (oldLeft - unit.movementLeft).coerceAtLeast(0.0))
        } else {
            val left = movementRemaining(speed, allowance)
            next = next.copy(fighters = next.fighters + (actor to unit.copy(movementLeft = left)))
            allowance
        }
        adjusted
    }
    val dodges = defensiveActions.dodges.filter { (actor, baseSpeed) ->
        !fighters.getValue(actor).unableToAct && walkingSpeed(actor, baseSpeed) > 0
    }
    return next.copy(defensiveActions = DefensiveActions(dodges, movement))
}

internal fun CombatState.dodgeAttackModifiers(trigger: Trigger, sight: SightLine): List<Modifier> {
    val defender = fighters.getValue(trigger.target)
    val attacker = fighters.getValue(trigger.source)
    val seesAttacker = sight.visible && Condition.BLINDED !in defender.conditions && !unseen(attacker, sight.defenderDetectsInvisible)
    return if (isDodging(trigger.target) && seesAttacker) listOf(Modifier.Disadvantage) else emptyList()
}

private fun CombatState.requireDefensiveAction(trigger: Trigger, baseSpeed: Double) {
    require(baseSpeed.isFinite() && baseSpeed >= 0)
    require(window == null && awaitingConcentration == null && !awaitingResistance)
    require(trigger.source == trigger.target && trigger.source in fighters && timedMasteries.current == trigger.source)
    require(canTakeNonMagicAction(trigger.source))
}

private fun movementRemaining(speed: Double, allowance: TurnMovement): Double {
    val total = speed * (allowance.dashes.toDouble() + 1.0)
    require(total.isFinite())
    return (total - allowance.spent).coerceAtLeast(0.0)
}

/** SRD 5.2.1 p.186: half current Speed, rounded down; zero Speed cannot stand. */
fun CombatState.standingCost(actor: ActorId, baseSpeed: Double): Double = kotlin.math.floor(walkingSpeed(actor, baseSpeed) / 2.0)

fun CombatState.canStand(actor: ActorId, baseSpeed: Double): Boolean {
    val unit = fighters.getValue(actor)
    val speed = walkingSpeed(actor, baseSpeed)
    return timedMasteries.current == actor &&
        window == null &&
        awaitingConcentration == null &&
        !awaitingResistance &&
        unit.actor.hp.value > 0 &&
        Condition.PRONE in unit.conditions &&
        speed > 0 &&
        unit.movementLeft >= standingCost(actor, baseSpeed)
}

/** Standing is movement, not an Action; admission and payment use the same current-Speed rule. */
fun CombatEngine.stand(state: CombatState, trigger: Trigger, baseSpeed: Double): CombatState {
    require(trigger.source == trigger.target && state.canStand(trigger.source, baseSpeed))
    val cost = state.standingCost(trigger.source, baseSpeed)
    return apply(state, trigger, Effect.RemoveCondition(Condition.PRONE)).payMovement(trigger.source, cost)
}
