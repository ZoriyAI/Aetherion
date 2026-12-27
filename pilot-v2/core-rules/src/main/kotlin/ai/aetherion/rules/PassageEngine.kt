package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.WeaponMastery

/** Resolve an agreed grid route one step at a time, pausing before crossing each threatened boundary. */
class PassageEngine(private val combat: CombatEngine) {
    fun begin(state: CombatState, request: Passage): PassageProgress {
        val order = request.copy(steps = request.steps.map { it.copy(options = it.options.toList()) })
        val unit = state.fighters.getValue(order.mover)
        if (order.travel is Travel.UsingReaction && !unit.canReact()) {
            require(state.window == null && state.awaitingConcentration == null)
            return PassageProgress(order, state, stopped = true)
        }
        order.validate(state)
        val started = if (order.travel is Travel.UsingReaction) {
            val self = Trigger(order.mover, order.mover, order.turn)
            combat.apply(state, self, Effect.SpendResource(Resource(Pool.REACTION)))
        } else {
            state
        }
        return advance(PassageProgress(order, started))
    }

    /** The client can select only a second strike bound to this crossing by the trusted resolver. */
    fun answer(
        progress: PassageProgress,
        actor: ActorId,
        version: Long,
        accept: Boolean,
        useAlternative: Boolean = false,
        weaponMastery: WeaponMastery? = null,
        onWeaponHit: ((CombatState, Trigger) -> CombatState)? = null,
    ): PassageProgress {
        validateRider(accept, useAlternative, weaponMastery, onWeaponHit)
        val window = requireNotNull(progress.state.window)
        val offered = progress.order.steps[progress.cursor].options[progress.nextOption - 1]
        require(window.againstProvoker && window.trigger.target == offered.reactor)
        require(window.trigger.source == progress.order.mover && window.trigger.turn == progress.order.turn)
        require(accept || !useAlternative)
        val option = if (useAlternative) requireNotNull(offered.alternative) else offered
        val chosen = window.copy(effect = Effect.AttackRoll(option.attackBonus, option.sight))
        val result = combat.respond(progress.state.copy(window = chosen), actor, version, accept)
        val after = if (accept) {
            val trigger = Trigger(actor, progress.order.mover, progress.order.turn)
            val hit = Effect.DealDamage(option.strike, option.damageBonus, DamageBasis.ATTACK)
            val damaged = applyMastery(combat.apply(result, trigger, hit), trigger, weaponMastery)
            // A trusted rider must resolve before the next reaction or the retained step is charged.
            if (damaged.impact != null && onWeaponHit != null) onWeaponHit(damaged, trigger) else damaged
        } else {
            result
        }
        return advance(progress.copy(state = after))
    }

    private fun validateRider(
        accept: Boolean,
        useAlternative: Boolean,
        mastery: WeaponMastery?,
        onHit: ((CombatState, Trigger) -> CombatState)?,
    ) {
        require(mastery == null || mastery in timedProperties)
        if (onHit != null) {
            require(accept && useAlternative && mastery == null)
        }
    }

    fun concentration(progress: PassageProgress, actor: ActorId, version: Long, bonus: Int): PassageProgress {
        val saved = combat.concentrationSave(progress.state, actor, version, bonus)
        return advance(progress.copy(state = saved))
    }

    fun resistance(progress: PassageProgress, actor: ActorId, version: Long, spend: Boolean): PassageProgress {
        val resolved = progress.state.resolveConcentrationResistance(actor, version, spend)
        return advance(progress.copy(state = resolved))
    }

    private fun advance(initial: PassageProgress): PassageProgress {
        var progress = initial
        while (!progress.completed && progress.waitingFor == null) {
            val order = progress.order
            if (order.provokes && progress.state.fighters.getValue(order.mover).immobile) {
                return progress.copy(stopped = true)
            }
            val step = order.steps[progress.cursor]
            if (!canAffordStep(progress, step)) return progress.copy(stopped = true)
            val pending = offer(progress, step)
            if (pending != null) return pending
            val next = move(progress, step)
            progress = progress.copy(state = next, cursor = progress.cursor + 1, nextOption = 0)
        }
        return progress
    }

    private fun canAffordStep(progress: PassageProgress, step: PassageStep): Boolean {
        if (progress.order.travel != Travel.Walk) return true
        val unit = progress.state.fighters.getValue(progress.order.mover)
        return unit.gridStepCost(step.difficult).value <= unit.movementLeft
    }

    private fun applyMastery(state: CombatState, trigger: Trigger, mastery: WeaponMastery?): CombatState {
        val impact = state.impact
        if (mastery == null || impact == null) return state
        if (mastery != WeaponMastery.SAP && impact.taken == 0) return state
        return state.applyTimedMastery(trigger.source, trigger.target, mastery)
    }

    private fun offer(progress: PassageProgress, step: PassageStep): PassageProgress? {
        val order = progress.order
        if (!order.provokes) return null
        for (index in progress.nextOption until step.options.size) {
            val option = step.options[index]
            if (option.crosses(progress.state, order.mover, step.to)) {
                val attack = Effect.AttackRoll(option.attackBonus, option.sight)
                val trigger = Trigger(order.mover, option.reactor, order.turn)
                val open = Effect.OpenReactionWindow(attack, againstProvoker = true)
                return progress.copy(state = combat.apply(progress.state, trigger, open), nextOption = index + 1)
            }
        }
        return null
    }

    private fun move(progress: PassageProgress, step: PassageStep): CombatState {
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
        return combat.apply(progress.state, trigger, effect)
    }
}
