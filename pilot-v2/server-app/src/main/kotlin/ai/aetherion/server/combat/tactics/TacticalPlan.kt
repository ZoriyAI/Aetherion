package ai.aetherion.server

import ai.aetherion.domain.ActorId

internal enum class PlanGoal { RETREAT_AND_END, APPROACH_AND_END }

@JvmRecord
internal data class TacticalPlan(
    val actor: String,
    val round: Int,
    val turn: Int,
    val openedRevision: Long,
    val decisionIndex: Int,
    val goal: PlanGoal,
    val target: String,
) {
    val step: String get() = goal.name.substringBefore("_AND_END") + ":" + target

    fun retained(after: PartyResult): TacticalPlan? {
        val order = after.frame.order
        if (after.outcome != null || order.current.raw != actor || order.round != round || order.index != turn) return null
        if (!uninterrupted(after.journal.decisions)) return null
        return if (after.reaction || arrived(after)) this else null
    }

    private fun uninterrupted(decisions: List<PartyDecision>): Boolean {
        val first = decisions.getOrNull(decisionIndex) ?: return false
        return first.owner == actor && first.key == step && decisions.drop(decisionIndex + 1).all { it.key == "DECLINE" }
    }

    private fun arrived(result: PartyResult): Boolean {
        val start = decisionIndex - (result.journal.decisions.size - result.turnFrames.lastIndex)
        val origin = result.turnFrames.getOrNull(start) ?: return false
        val order = BattleOrder.valueOf(step.substringBefore(':'))
        val destination = partyMovementDestination(origin, order, ActorId(target)) ?: return false
        val moved = origin.state.fighters.getValue(origin.next).point != destination
        return moved && result.frame.state.fighters.getValue(origin.next).point == destination && "END_TURN" in result.legal
    }

    fun validate(result: PartyResult, revision: Long) {
        require(openedRevision in 1..revision && target in result.actors && actor !in result.actors)
        require(retained(result) != null)
    }

    companion object {
        fun options(current: PartyResult, candidates: List<String>): List<String> {
            if (!current.npc || current.reaction || current.frame.next != current.frame.order.current) return emptyList()
            return candidates.mapNotNull { key ->
                val target = key.substringAfter(':', "")
                val verb = key.substringBefore(':')
                if (target in current.actors && verb in listOf("APPROACH", "RETREAT")) "${verb}_AND_END:$target" else null
            }
        }

        fun open(order: String, current: PartyResult, revision: Long): TacticalPlan? {
            val goal = PlanGoal.entries.find { it.name == order.substringBefore(':') } ?: return null
            val turn = current.frame.order
            return TacticalPlan(
                turn.current.raw,
                turn.round,
                turn.index,
                revision,
                current.journal.decisions.size,
                goal,
                order.substringAfter(':'),
            )
        }
    }
}
