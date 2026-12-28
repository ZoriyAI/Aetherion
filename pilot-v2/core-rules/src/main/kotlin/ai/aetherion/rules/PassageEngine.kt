package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WeaponMastery

/** Resolve an agreed grid route one step at a time, pausing before crossing each threatened boundary. */
class PassageEngine(private val combat: CombatEngine) {
    fun begin(state: CombatState, request: Passage): PassageProgress {
        val order = request.copy(
            steps = request.steps.map { step ->
                step.copy(options = step.options.map { it.copy(martialOptions = it.martialOptions.toMap()) })
            },
        )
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

    /** Select only a weapon and grip bound to this crossing by the trusted resolver. */
    fun answer(
        progress: PassageProgress,
        actor: ActorId,
        version: Long,
        accept: Boolean,
        useAlternative: Boolean = false,
        weaponMastery: WeaponMastery? = null,
        onWeaponHit: ((CombatState, Trigger) -> CombatState)? = null,
        twoHands: Boolean = false,
        sneak: SneakAttack? = null,
        martial: String? = null,
    ): PassageProgress {
        require(progress.pendingSneak == null)
        if (martial != null) {
            validateMartialChoice(accept, useAlternative, twoHands, sneak, weaponMastery, onWeaponHit)
        }
        validateRider(accept, useAlternative, weaponMastery, onWeaponHit, sneak)
        val window = requireNotNull(progress.state.window)
        val offered = progress.order.steps[progress.cursor].options[progress.nextOption - 1]
        require(window.againstProvoker && window.trigger.target == offered.reactor)
        require(window.trigger.source == progress.order.mover && window.trigger.turn == progress.order.turn)
        require(accept || !useAlternative)
        val option = offered.selected(useAlternative, twoHands, martial)
        require(!accept || option.crosses(progress.state, progress.order.mover, progress.order.steps[progress.cursor].to))
        val chosen = window.copy(effect = Effect.AttackRoll(option.attackBonus, option.sight))
        val result = combat.respond(progress.state.copy(window = chosen), actor, version, accept)
        if (!accept) return advance(progress.copy(state = result))
        val trigger = Trigger(actor, progress.order.mover, progress.order.turn)
        val hit = Effect.DealDamage(option.strike, option.damageBonus, DamageBasis.ATTACK)
        if (sneak?.eligible(result, trigger) == true) {
            val pending = PassageSneak(trigger, sneak, hit, weaponMastery, onWeaponHit != null)
            return progress.copy(state = result, pendingSneak = pending)
        }
        val after = combat.passageDamage(result, trigger, hit, weaponMastery, onWeaponHit)
        return advance(progress.copy(state = after))
    }

    fun finishSneak(
        progress: PassageProgress,
        actor: ActorId,
        version: Long,
        use: Boolean,
        onWeaponHit: ((CombatState, Trigger) -> CombatState)? = null,
    ): PassageProgress {
        val pending = requireNotNull(progress.pendingSneak)
        require(actor == pending.trigger.source && progress.state.version == version)
        require(pending.needsWeaponHit == (onWeaponHit != null))
        val damage = pending.damage.copy(sneak = pending.sneak.takeIf { use })
        val state = combat.passageDamage(progress.state, pending.trigger, damage, pending.mastery, onWeaponHit)
        return advance(progress.copy(state = state, pendingSneak = null))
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
            val next = combat.movePassage(progress, step)
            progress = progress.copy(state = next, cursor = progress.cursor + 1, nextOption = 0)
        }
        return progress
    }

    private fun canAffordStep(progress: PassageProgress, step: PassageStep): Boolean {
        if (progress.order.travel != Travel.Walk) return true
        val unit = progress.state.fighters.getValue(progress.order.mover)
        return unit.gridStepCost(step.difficult).value <= unit.movementLeft
    }

    private fun offer(progress: PassageProgress, step: PassageStep): PassageProgress? {
        val order = progress.order
        if (!order.provokes) return null
        for (index in progress.nextOption until step.options.size) {
            val option = step.options[index]
            if (option.crosses(progress.state, order.mover, step.to) ||
                option.martialOptions.values.any { it.crosses(progress.state, order.mover, step.to) }
            ) {
                val attack = Effect.AttackRoll(option.attackBonus, option.sight)
                val trigger = Trigger(order.mover, option.reactor, order.turn)
                val open = Effect.OpenReactionWindow(attack, againstProvoker = true)
                return progress.copy(state = combat.apply(progress.state, trigger, open), nextOption = index + 1)
            }
        }
        return null
    }
}

private fun validateMartialChoice(
    accept: Boolean,
    useAlternative: Boolean,
    twoHands: Boolean,
    sneak: SneakAttack?,
    mastery: WeaponMastery?,
    onHit: ((CombatState, Trigger) -> CombatState)?,
) {
    require(accept && !useAlternative && !twoHands && sneak == null && mastery == null && onHit == null)
}

private fun validateRider(
    accept: Boolean,
    useAlternative: Boolean,
    mastery: WeaponMastery?,
    onHit: ((CombatState, Trigger) -> CombatState)?,
    sneak: SneakAttack?,
) {
    require(sneak == null || (accept && useAlternative))
    require(mastery == null || mastery in timedProperties)
    if (onHit != null) {
        require(accept && useAlternative && mastery == null)
    }
}
