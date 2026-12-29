package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel

/** Only the activated turn owns this restricted action; feature stock belongs to the combatant. */
data class SurgeTurn(val owner: ActorId? = null, val available: Boolean = false, val spent: Boolean = false) {
    init {
        require(owner != null || (!available && !spent))
        require(!available || spent)
    }
}

/** SRD 5.2.1 p48. Supply Fighter level, never combined character level. */
class ActionSurge(level: CharacterLevel) {
    val maximum: Int = when {
        level.value < 2 -> 0
        level.value < 17 -> 1
        else -> 2
    }

    private val pool = Resource(Pool.ACTION_SURGE)

    fun uses(actor: Combatant): Counter {
        val stored = actor.resources[pool] ?: return Counter(maximum, maximum)
        require(stored.maximum == maximum)
        return stored
    }

    fun canUse(state: CombatState, actor: ActorId): Boolean {
        if (maximum == 0 || !state.hasOpenActionTurn(actor)) return false
        if (state.surgeTurn.spent) return false
        return uses(state.fighters.getValue(actor)).left > 0
    }

    /** Activation spends only feature stock, with no roll or ordinary action expenditure. */
    fun use(state: CombatState, actor: ActorId): CombatState {
        require(canUse(state, actor))
        val unit = state.fighters.getValue(actor)
        val initial = unit.copy(resources = unit.resources + (pool to uses(unit)))
        return state.replace(initial.adjust(pool, 1, true)).copy(
            surgeTurn = SurgeTurn(actor, available = true, spent = true),
            resistibleSaveVersion = null,
            version = Math.incrementExact(state.version),
        )
    }
}

/** A turn-scoped extra action never appears in the unrestricted ACTION pool. */
fun CombatState.hasSurgeAction(actor: ActorId): Boolean = timedMasteries.current == actor &&
    surgeTurn.owner == actor &&
    surgeTurn.available

fun CombatState.canTakeNonMagicAction(actor: ActorId): Boolean = hasOpenActionTurn(actor) &&
    (hasSurgeAction(actor) || (fighters.getValue(actor).resources[Resource(Pool.ACTION)]?.left ?: 0) > 0)

/**
 * Consume the restricted action first, preserving the ordinary action for Magic or other legal actions.
 * Starting a different full action forfeits unfinished attacks under SRD One Thing at a Time.
 * [ExtraAttack.pay] consumes an existing attack continuation before this full-action entry point.
 */
fun CombatEngine.spendNonMagicAction(state: CombatState, trigger: Trigger): CombatState {
    require(state.canTakeNonMagicAction(trigger.source))
    if (!state.hasSurgeAction(trigger.source)) {
        return apply(state, trigger.copy(target = trigger.source), Effect.SpendResource(Resource(Pool.ACTION)))
    }
    StateInvariantChecker().check(state.campaign())
    return state.forfeitAttack(trigger.source).copy(
        surgeTurn = state.surgeTurn.copy(available = false),
        resistibleSaveVersion = null,
        version = Math.incrementExact(state.version),
    )
}

/** Common active-turn guard for ordinary actions, Action Surge and Attack-action continuation. */
internal fun CombatState.hasOpenActionTurn(actor: ActorId): Boolean {
    if (window != null || awaitingConcentration != null || awaitingResistance || timedMasteries.current != actor) return false
    val unit = fighters[actor] ?: return false
    return !unit.death.dead && !unit.unableToAct
}
