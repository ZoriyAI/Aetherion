package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.relocated

/** Private proposal policy only. PartyField still admits every historical legal movement. */
internal object PartyTacticsCandidates {
    fun select(current: PartyResult): List<String> {
        val frame = current.frame
        if (!current.npc || frame.next != frame.order.current || interrupted(frame)) return current.legal
        val actor = frame.order.current
        val unit = frame.state.fighters.getValue(actor)
        val present = situation(frame, actor, unit.point)
        val changed = current.turnFrames.indexOfLast { situation(it, actor, unit.point) != present }
        val positions = current.turnFrames.drop(changed + 1).filterNot(::interrupted)
            .map { it.state.fighters.getValue(actor).point }
            .fold(emptyList<Point3>()) { visits, point -> if (visits.lastOrNull() == point) visits else visits + point }
        val canAct = (unit.resources[Resource(Pool.ACTION)]?.left ?: 0) > 0
        return current.legal.filter { allowed(destination(frame, it), positions, canAct) }
    }

    private fun allowed(destination: Point3?, positions: List<Point3>, canAct: Boolean): Boolean {
        if (destination == null) return true
        val visits = positions.count { it == destination }
        if (visits == 0) return true
        // The return leg may enable an unused action. Replaying an already traversed edge
        // would invite another identical interruption even when the target label changes.
        val repeated = positions.zipWithNext().any { (from, to) -> from == positions.last() && to == destination }
        return canAct && visits == 1 && !repeated
    }

    private fun destination(frame: CampaignBattleFrame, key: String): Point3? = when (key.substringBefore(':')) {
        "APPROACH" -> partyMovementDestination(frame, BattleOrder.APPROACH, ActorId(key.substringAfter(':')))
        "RETREAT" -> partyMovementDestination(frame, BattleOrder.RETREAT, ActorId(key.substringAfter(':')))
        else -> null
    }

    private fun interrupted(frame: CampaignBattleFrame) = frame.passage != null ||
        frame.state.window != null ||
        frame.state.awaitingConcentration != null ||
        frame.deathSaveDue ||
        frame.truce

    /** Ignore movement cost and transient event bookkeeping, retain actual tactical consequences. */
    private fun situation(frame: CampaignBattleFrame, actor: ActorId, anchor: Point3): Pair<CombatState, Set<ActorId>> {
        val unit = frame.state.fighters.getValue(actor)
        val state = frame.state.copy(
            fighters = frame.state.fighters + (actor to unit.relocated(anchor, 0.0)),
            defensiveActions = frame.state.defensiveActions.copy(movement = emptyMap()),
            version = 0,
            window = null,
            test = null,
            impact = null,
            awaitingConcentration = null,
            sight = null,
        )
        return state to frame.disengaged
    }
}
