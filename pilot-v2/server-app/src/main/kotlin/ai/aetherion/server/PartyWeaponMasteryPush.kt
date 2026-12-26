package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import kotlin.math.abs

/** Push is offered only on the reviewed empty open grid, with every crossed square unoccupied. */
internal object PartyWeaponMasteryPush {
    private fun openGrid(state: CombatState) =
        state.metric == DistanceMetric.TACTICAL_GRID_5FT && state.hazards.isEmpty() && state.entities.isEmpty()

    fun destination(state: CombatState, source: ActorId, target: ActorId, order: PartyWeaponMasteryOrder): Point3? {
        if (!openGrid(state)) return null
        val unit = state.fighters.getValue(target)
        if (unit.actor.activeConcentrations.isNotEmpty()) return null
        val origin = state.fighters.getValue(source).point
        val delta = unit.point - origin
        if (delta.z != 0.0 || maxOf(abs(delta.x), abs(delta.y)) != 5.0) return null
        val steps = when (order) {
            PartyWeaponMasteryOrder.PUSH5 -> 1
            PartyWeaponMasteryOrder.PUSH10 -> 2
            else -> return null
        }
        val occupied = state.fighters.filterKeys { it != target }.values.map { it.point }.toSet()
        val path = (1..steps).map { step -> Point3(unit.point.x + delta.x * step, unit.point.y + delta.y * step, unit.point.z) }
        return path.last().takeIf { path.none { it in occupied } }
    }

    fun resolve(state: CombatState, trigger: Trigger, order: PartyWeaponMasteryOrder, combat: CombatEngine): CombatState {
        val destination = requireNotNull(destination(state, trigger.source, trigger.target, order))
        // ForcedMovement spends no movement and opens no opportunity window. CombatEngine releases broken grapples.
        return combat.apply(state, trigger, Effect.ForcedMovement(destination, Feet(10)))
    }
}
