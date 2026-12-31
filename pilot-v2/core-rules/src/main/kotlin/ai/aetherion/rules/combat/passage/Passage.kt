package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike

/** Only a trusted resolver can supply the legal melee options, visibility and simultaneous order. */
data class MeleeOption(
    val reactor: ActorId,
    val reach: Feet,
    val sight: SightLine,
    val attackBonus: Int,
    val strike: WeaponStrike,
    val damageBonus: Int,
    val alternative: MeleeOption? = null,
    val twoHandedStrike: WeaponStrike? = null,
    val martialOptions: Map<String, MeleeOption> = emptyMap(),
    val damageDiceRule: DamageDiceRule = DamageDiceRule.AS_ROLLED,
    val twoHandedDamageDiceRule: DamageDiceRule = DamageDiceRule.AS_ROLLED,
    val attackAbility: CheckAbility? = null,
) {
    init {
        require(reach.value > 0)
        alternative?.let {
            require(it.reactor == reactor && it.reach == reach && it.sight == sight && it.alternative == null)
        }
        twoHandedStrike?.let {
            require(it.type == strike.type && it.dice != null && strike.dice != null)
        }
        martialOptions.forEach { (key, option) ->
            require(key.startsWith("ART_") && key.length > 4)
            require(option.reactor == reactor && option.alternative == null && option.martialOptions.isEmpty())
        }
        for (dice in listOfNotNull(strike.dice, twoHandedStrike?.dice)) {
            require(dice.count.value <= 1000 && dice.sides.value > 1)
        }
    }

    internal fun selected(useAlternative: Boolean, twoHands: Boolean, martial: String? = null): MeleeOption {
        if (martial != null) return requireNotNull(martialOptions[martial])
        if (!useAlternative) {
            require(!twoHands)
            return this
        }
        val weapon = requireNotNull(alternative)
        return if (twoHands) {
            weapon.copy(strike = requireNotNull(weapon.twoHandedStrike), damageDiceRule = weapon.twoHandedDamageDiceRule)
        } else {
            weapon
        }
    }

    /** Identical reach and visibility test for movement previews and live windows, including martial variants. */
    fun offersReaction(
        state: CombatState,
        mover: ActorId,
        destination: Point3,
        from: Point3 = state.fighters.getValue(mover).point,
    ): Boolean = crosses(state, mover, destination, from) || martialOptions.values.any { it.crosses(state, mover, destination, from) }

    /** Combines shared admission with the bound option’s sight, reach and target restrictions. */
    internal fun crosses(
        state: CombatState,
        mover: ActorId,
        destination: Point3,
        from: Point3 = state.fighters.getValue(mover).point,
    ): Boolean {
        val defender = state.fighters.getValue(reactor)
        val moving = state.fighters.getValue(mover)
        if (!state.canMakeOpportunityAttack(reactor) || !defender.canStrike(mover)) return false
        if (!sight.visible || Condition.BLINDED in defender.conditions) return false
        if (Condition.INVISIBLE in moving.conditions && !sight.attackerDetectsInvisible) return false
        return state.metric.within(defender.point, from, reach) &&
            !state.metric.within(defender.point, destination, reach)
    }
}

internal fun Combatant.canReact() = !unableToAct && (resources[Resource(Pool.REACTION)]?.left ?: 0) > 0

internal fun Combatant.canStrike(target: ActorId) = instancesOf(Condition.CHARMED).none { it.source == target }

data class PassageStep(val to: Point3, val difficult: Boolean, val options: List<MeleeOption>) {
    init {
        require(options.map { it.reactor }.distinct().size == options.size)
    }
}

sealed interface Travel {
    data object Walk : Travel
    data class UsingReaction(val allowance: Feet) : Travel
    data class Displacement(val maximum: Feet) : Travel
    data object Teleport : Travel
}

data class Passage(
    val mover: ActorId,
    val turn: TurnId,
    val travel: Travel,
    val steps: List<PassageStep>,
    val disengaged: Boolean = false,
) {
    init {
        require(steps.isNotEmpty() && steps.size <= 1024)
        require(travel != Travel.Teleport || steps.size == 1)
    }

    internal val provokes get() = !disengaged && (travel == Travel.Walk || travel is Travel.UsingReaction)

    internal fun validate(state: CombatState) {
        require(state.window == null && state.awaitingConcentration == null)
        require(state.metric == DistanceMetric.TACTICAL_GRID_5FT)
        var unit = state.fighters.getValue(mover)
        if (travel is Travel.UsingReaction) unit = unit.copy(movementLeft = travel.allowance.value.toDouble())
        if (travel is Travel.Displacement) require(steps.size * 5 <= travel.maximum.value)
        for (step in steps) {
            require(step.options.all { it.reactor != mover && it.reactor in state.fighters })
            val distance = state.metric.feet(unit.point, step.to)
            require(if (travel == Travel.Teleport) distance > 0 else distance == 5.0)
            unit = when (travel) {
                Travel.Walk, is Travel.UsingReaction -> unit.move(Effect.MoveActor(step.to, step.difficult), state)
                else -> unit.copy(point = step.to)
            }
        }
    }
}

/** The step at cursor has not yet been charged. The responder at nextOption - 1 owns a pending attack. */
data class PassageProgress internal constructor(
    val order: Passage,
    val state: CombatState,
    val cursor: Int = 0,
    val nextOption: Int = 0,
    val stopped: Boolean = false,
    val pendingSneak: PassageSneak? = null,
    val pendingDamage: Trigger? = null,
) {
    val completed get() = cursor == order.steps.size
    val waitingFor
        get() = pendingSneak?.trigger?.source ?: state.window?.trigger?.target ?: state.awaitingConcentration?.target
            ?: pendingDamage?.target

    /** Retain the suspended route while the trusted caller scopes temporary test modifiers. */
    fun withState(next: CombatState): PassageProgress {
        require(next.fighters.keys == state.fighters.keys && next.version == state.version)
        return copy(state = next)
    }
}

internal fun CombatEngine.movePassage(progress: PassageProgress, step: PassageStep): CombatState {
    val order = progress.order
    val trigger = Trigger(order.mover, order.mover, order.turn)
    val effect = when (order.travel) {
        Travel.Walk -> Effect.MoveActor(step.to, step.difficult)
        is Travel.UsingReaction, is Travel.Displacement -> Effect.ForcedMovement(step.to, Feet(5))
        Travel.Teleport -> {
            val from = progress.state.fighters.getValue(order.mover).point
            Effect.ForcedMovement(step.to, Feet(progress.state.metric.feet(from, step.to).toInt()))
        }
    }
    return apply(progress.state, trigger, effect)
}
