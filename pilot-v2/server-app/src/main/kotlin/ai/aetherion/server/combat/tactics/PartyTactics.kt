package ai.aetherion.server

import ai.aetherion.domain.Point3

/** Private model input only; recorded replay supplies facts, never a new combat restriction. */
internal object PartyTactics {
    fun candidates(current: PartyResult): List<String> = PartyTacticsCandidates.select(current)

    fun history(current: PartyResult): PartyTacticsTurn {
        val log = current.journal
        val chronological = current.turnFrames
        val end = log.decisions.size - chronological.lastIndex
        require(end >= 0 && chronological.last() == current.frame)
        val actor = current.frame.order.current
        val start = chronological.first().state.fighters.getValue(actor).point
        val visited = linkedSetOf(start)
        val steps = log.decisions.drop(end).mapIndexed { i, decision ->
            val after = chronological[i + 1]
            val position = after.state.fighters.getValue(actor).point
            val moved = chronological[i].state.fighters.getValue(actor).point != position
            val revisited = moved && position in visited
            visited.add(position)
            PartyTacticsStep(decision.owner, decision.key, position, moved, revisited, after.hit, after.damage, after.healed)
        }
        return PartyTacticsTurn(
            actor.raw,
            current.frame.order.round,
            current.frame.order.index,
            start,
            steps.takeLast(16),
            (steps.size - 16).coerceAtLeast(0),
            visited.toList(),
        )
    }
}

@JvmRecord
internal data class PartyTacticsTurn(
    val actor: String,
    val round: Int,
    val index: Int,
    val start: Point3,
    val decisions: List<PartyTacticsStep>,
    val earlierDecisions: Int,
    val visitedPositions: List<Point3>,
)

@JvmRecord
internal data class PartyTacticsStep(
    val owner: String,
    val order: String,
    val position: Point3,
    val moved: Boolean,
    val revisited: Boolean,
    val hit: Boolean?,
    val damage: Int?,
    val healed: Int?,
)
