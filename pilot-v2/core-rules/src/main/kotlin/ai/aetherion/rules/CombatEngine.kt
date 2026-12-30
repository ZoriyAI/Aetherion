package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.RollKind

/**
 * Single server adjudicator for an arbitrary roster. Commands are authorized by the caller.
 * Spending an ordinary ACTION starts a new full action and ends that actor's unfinished [AttackTurn].
 * Bonus Actions, reactions and movement never consume Attack-action continuation.
 */
class CombatEngine(catalog: CatalogRepository, blueprints: ReviewedBlueprints, private val dice: DicePort) {
    val fireBreath = FireBreath(this, dice)
    private val rolls = CombatRolls(dice)
    private val checks = CombatChecks(rolls)
    private val health = HealthEffects(DamageRules(dice))
    private val world = WorldEffects(catalog, blueprints)
    private val invariants = StateInvariantChecker()

    fun rollHealing(count: DiceCount, sides: DieSides): List<Int> {
        require(count.value <= 18)
        return List(count.value) { dice.checked(sides) }
    }

    fun apply(state: CombatState, trigger: Trigger, effect: Effect): CombatState {
        require(state.window == null && state.awaitingConcentration == null)
        invariants.check(state.campaign())
        val base = state.copy(resistibleSaveVersion = null)
        return checked(execute(base, trigger, effect, 1, 0))
    }

    fun concentrationSave(state: CombatState, actor: ActorId, version: Long, bonus: Int): CombatState {
        val trigger = requireNotNull(state.awaitingConcentration)
        require(actor == trigger.target && state.version == version && !state.awaitingResistance)
        val dc = requireNotNull(state.impact?.concentrationDc)
        val target = state.fighters.getValue(actor)
        val test = rolls.test(trigger, RollKind.CONCENTRATION, bonus, dc.value, target)
        if (!test.success && target.canResist) return checked(state.copy(test = test, resistibleSaveVersion = null))
        val result = if (test.success) target else target.update(concentration = emptyList())
        return checked(state.replace(result).copy(test = test, awaitingConcentration = null, resistibleSaveVersion = null))
    }

    /**
     * Answers the bound window once. Opportunity Attack admission is rechecked before payment, while other reactions
     * keep their ordinary eligibility even under [SpellRider.SHOCKING_GRASP]. Declining never spends a Reaction.
     */
    fun respond(state: CombatState, actor: ActorId, nonce: Long, accept: Boolean): CombatState {
        val window = requireNotNull(state.window)
        require(window.nonce == nonce && state.version == nonce && actor == window.trigger.target)
        val base = state.copy(window = null, resistibleSaveVersion = null)
        if (!accept) return checked(base)
        val responder = base.fighters.getValue(actor)
        require(!responder.unableToAct)
        require(!window.againstProvoker || base.canMakeOpportunityAttack(actor))
        val paid = base.replace(responder.adjust(Resource(Pool.REACTION), 1, true))
        val reactionTrigger = if (window.againstProvoker) {
            Trigger(window.trigger.target, window.trigger.source, window.trigger.turn)
        } else {
            window.trigger
        }
        return checked(execute(paid, reactionTrigger, window.effect, 1, window.depth))
    }

    private fun checked(state: CombatState): CombatState {
        invariants.check(state.campaign())
        return state.copy(version = Math.incrementExact(state.version))
    }

    private fun execute(state: CombatState, trigger: Trigger, op: Effect, depth: Int, chain: Int): CombatState {
        if (depth > MAX_EFFECT_DEPTH) throw RuleError.TriggerLoopDetected()
        require(trigger.source in state.fighters)
        val target = state.fighters.getValue(trigger.target)
        return when (op) {
            is Effect.Check -> checks.resolve(state, trigger, op)
            is Effect.Health -> health.resolve(state, trigger, op).releaseBrokenGrapples()
            is Effect.World -> world.apply(state, trigger, op).releaseBrokenGrapples()
            is Effect.Spatial -> spatial(state, trigger, op, target).releaseBrokenGrapples()
            is Effect.ConditionalBranch -> {
                val branch = select(state, target, trigger, op)
                if (branch == null) state else execute(state, trigger, branch, depth + 1, chain)
            }
            else -> economy(state, target, trigger, op, chain)
        }
    }

    private fun select(state: CombatState, target: Combatant, trigger: Trigger, op: Effect.ConditionalBranch): Effect? =
        if (test(state, target, trigger, op.predicate)) op.yes else op.no

    private fun economy(state: CombatState, target: Combatant, trigger: Trigger, op: Effect, chain: Int): CombatState = when (op) {
        is Effect.CastWithSlot -> state.spendForCasting(trigger, op.circle)
        is Effect.SpendResource -> {
            val paid = state.replace(target.adjust(op.resource, op.amount, true))
            if (op.resource.pool == Pool.ACTION) paid.forfeitAttack(trigger.target) else paid
        }
        is Effect.RestoreResource -> state.replace(target.adjust(op.resource, op.amount, false))
        is Effect.RegisterModifier -> {
            val active = if (op.value == null) target.modifiers - op.key else target.modifiers + (op.key to op.value)
            state.replace(target.copy(modifiers = active))
        }
        is Effect.OpenReactionWindow -> openReaction(state, target, trigger, op, chain)
        else -> error("Expected economy operation")
    }

    /** Rejects a forbidden Opportunity Attack before opening a window; ordinary reactions share only resource/incapacity checks. */
    private fun openReaction(
        state: CombatState,
        target: Combatant,
        trigger: Trigger,
        op: Effect.OpenReactionWindow,
        chain: Int,
    ): CombatState {
        if (chain >= MAX_REACTION_CHAIN_DEPTH) throw RuleError.TriggerLoopDetected()
        require(!target.unableToAct && (target.resources[Resource(Pool.REACTION)]?.left ?: 0) > 0)
        require(!op.againstProvoker || state.canMakeOpportunityAttack(trigger.target))
        return state.copy(window = Reaction(trigger, Math.incrementExact(state.version), op.onAccept, chain + 1, op.againstProvoker))
    }

    private fun spatial(state: CombatState, trigger: Trigger, op: Effect.Spatial, target: Combatant): CombatState = when (op) {
        is Effect.AreaTemplate -> state.copy(areas = state.areas + op.placement)
        is Effect.CheckCoverAndLineOfSight -> state.copy(
            lines = state.lines + ((trigger.source to trigger.target) to op.path),
            sight = op.path,
        )
        is Effect.MoveActor -> state.relocate(target.move(op, state))
        is Effect.ForcedMovement -> {
            require(state.metric.feet(target.point, op.destination) <= op.maximum.value)
            state.relocate(target.copy(point = op.destination))
        }
        is Effect.ApplyTerrainHazard -> state.copy(hazards = state.hazards + Hazard(op.placement, op.onEntry, trigger.source))
    }

    private fun test(state: CombatState, target: Combatant, trigger: Trigger, predicate: Predicate) = when (predicate) {
        Predicate.BLOODIED -> target.actor.hp.value <= target.actor.maxHp.value / 2
        Predicate.AT_ZERO -> target.actor.hp.value == 0
        Predicate.CONCENTRATING -> target.actor.activeConcentrations.isNotEmpty()
        Predicate.LAST_SUCCESS -> requireNotNull(state.test?.takeIf { it.trigger == trigger }).success
    }

    private companion object {
        const val MAX_EFFECT_DEPTH = 16
        const val MAX_REACTION_CHAIN_DEPTH = 8
    }
}
