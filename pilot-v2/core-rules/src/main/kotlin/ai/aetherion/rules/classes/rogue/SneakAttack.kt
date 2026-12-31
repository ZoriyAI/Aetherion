package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.RollKind

/**
 * Trusted server grant after checking Rogue levels and the weapon's Finesse/Ranged catalog property.
 * Allies are exact adjudicated identities, never inferred from presentation or proximity alone.
 */
data class SneakAttack(val rogueLevel: Int, val allies: Set<ActorId>) {
    init {
        require(rogueLevel in 1..20)
    }

    val dice: Int get() = (rogueLevel + 1) / 2

    fun eligible(state: CombatState, trigger: Trigger): Boolean {
        if (!ready(state, trigger)) return false
        val hit = state.test?.takeIf { it.trigger == trigger && it.kind == RollKind.ATTACK } ?: return false
        if (!state.attackHits(hit) || hit.disadvantage) return false
        return hit.advantage || allies.any { supports(state, trigger, it) }
    }

    private fun ready(state: CombatState, trigger: Trigger): Boolean {
        val source = state.fighters[trigger.source] ?: return false
        val target = state.fighters[trigger.target] ?: return false
        return trigger.source != trigger.target &&
            !source.unableToAct &&
            !source.death.dead &&
            !target.death.dead &&
            trigger.source !in state.sneakAttackUsed
    }

    private fun supports(state: CombatState, trigger: Trigger, id: ActorId): Boolean {
        val ally = state.fighters[id] ?: return false
        val target = state.fighters.getValue(trigger.target)
        return id != trigger.source &&
            id != trigger.target &&
            !ally.death.dead &&
            !ally.unableToAct &&
            state.metric.within(ally.point, target.point, Feet(5))
    }
}
