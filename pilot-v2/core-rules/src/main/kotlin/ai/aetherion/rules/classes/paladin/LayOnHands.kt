package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.Feet

/** SRD 5.2.1 pp. 53–54. Supply Paladin level, never combined character level. */
class LayOnHands(level: CharacterLevel) {
    val maximum: Int = Math.multiplyExact(5, level.value)
    private val pool = Resource(Pool.LAY_ON_HANDS)
    private val bonus = Resource(Pool.BONUS_ACTION)

    /** Historical sheets start full; level growth preserves the expenditure without writing during a read. */
    fun uses(actor: Combatant): Counter {
        val stored = actor.resources[pool] ?: return Counter(maximum, maximum)
        require(stored.maximum in 5..maximum && stored.maximum % 5 == 0)
        return Counter(maximum - (stored.maximum - stored.left), maximum)
    }

    /** Outside initiative, the caller supplies only recipients in the same scene; combat coordinates are stale. */
    fun canTouch(state: CombatState, source: ActorId, target: ActorId, inCombat: Boolean): Boolean {
        if (!uninterrupted(state)) return false
        val actor = state.fighters[source] ?: return false
        val recipient = state.fighters[target] ?: return false
        if (!available(actor) || recipient.death.dead) return false
        if (!inCombat) return true
        if (!ownBonus(state, source, actor)) return false
        return touching(state, actor, recipient)
    }

    private fun touching(state: CombatState, actor: Combatant, recipient: Combatant): Boolean {
        if (actor.actor.id == recipient.actor.id) return true
        return state.metric.within(actor.point, recipient.point, Feet(5)) &&
            state.lines[actor.actor.id to recipient.actor.id]?.directPath == true
    }

    private fun available(actor: Combatant): Boolean = !actor.death.dead && !actor.unableToAct && uses(actor).left > 0

    private fun uninterrupted(state: CombatState): Boolean =
        state.window == null && state.awaitingConcentration == null && !state.awaitingResistance

    private fun ownBonus(state: CombatState, source: ActorId, actor: Combatant): Boolean =
        state.timedMasteries.current == source && (actor.resources[bonus]?.left ?: 0) > 0

    /** Validate the entire request before creating the paid state. The feature never rolls or casts. */
    fun apply(engine: CombatEngine, state: CombatState, trigger: Trigger, points: Int, cleanse: Boolean, inCombat: Boolean): CombatState {
        require(points >= 0 && (points > 0 || cleanse))
        require(canTouch(state, trigger.source, trigger.target, inCombat))
        val actor = state.fighters.getValue(trigger.source)
        val recipient = state.fighters.getValue(trigger.target)
        require(!cleanse || Condition.POISONED in recipient.conditions)
        val cost = points.toLong() + if (cleanse) 5L else 0L
        require(cost <= uses(actor).left)
        val stocked = actor.copy(resources = actor.resources + (pool to uses(actor)))
        val charged = stocked.adjust(pool, cost.toInt(), true)
        val paid = state.replace(if (inCombat) charged.adjust(bonus, 1, true) else charged)
        val healed = engine.apply(paid, trigger, Effect.Heal(points))
        return if (cleanse) engine.apply(healed, trigger, Effect.RemoveCondition(Condition.POISONED)) else healed
    }
}
