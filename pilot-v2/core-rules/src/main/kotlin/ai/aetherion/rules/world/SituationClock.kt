package ai.aetherion.rules

import ai.aetherion.domain.ClockReading
import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessId
import ai.aetherion.domain.ProcessKind
import ai.aetherion.domain.ProcessMilestone
import ai.aetherion.domain.ProcessResult
import ai.aetherion.domain.ProcessStatus
import ai.aetherion.domain.SituationEvidence
import ai.aetherion.domain.TurnId

sealed interface ProcessChange {
    data class Shift(val steps: Int) : ProcessChange {
        init {
            require(steps != 0)
        }
    }
    data object Stop : ProcessChange
}

/** Authored with the accepted situation. No untrusted request supplies steps or effects. */
class ProcessPlan(
    val id: ProcessId,
    val kind: ProcessKind,
    val scope: EntityId,
    val source: EntityId,
    val capacity: Int,
    val consequence: FactKey,
    changes: Map<FactKey, ProcessChange>,
    milestones: List<ProcessMilestone> = emptyList(),
    val visibility: Disclosure = Disclosure.VISIBLE,
    val clue: FactKey? = null,
) {
    val changes = buildMap { putAll(changes) }
    val milestones = buildList { addAll(milestones.sortedBy { it.at }) }

    init {
        require(capacity > 0 && changes.isNotEmpty())
        require(visibility == Disclosure.VISIBLE || clue != null)
        require(milestones.all { it.at in 1 until capacity })
        require(milestones.distinctBy { it.at }.size == milestones.size)
        require((milestones.map { it.fact } + consequence).distinct().size == milestones.size + 1)
        require(changes.values.filterIsInstance<ProcessChange.Shift>().all { it.steps in -capacity..capacity })
    }
}

/** One accepted event may affect several processes, but never the same process twice. */
class SituationClock private constructor(
    val plan: ProcessPlan,
    val reading: ClockReading,
    val facts: List<ProcessResult>,
    private val applied: Map<TurnId, SituationEvidence>,
) {
    constructor(plan: ProcessPlan) : this(
        plan,
        ClockReading(0, plan.capacity, ProcessStatus.ACTIVE),
        emptyList(),
        emptyMap(),
    )

    /** The journal is owned by the engine. The caller can only refer to a committed cause. */
    fun consider(cause: TurnId, journal: Map<TurnId, SituationEvidence>): SituationClock {
        val event = journal[cause] ?: return this
        require(event.turn == cause)
        applied[cause]?.let {
            require(it == event)
            return this
        }
        if (reading.status != ProcessStatus.ACTIVE || plan.source != event.source || plan.scope != event.scope) return this
        val change = plan.changes[event.fact] ?: return this
        val next = when (change) {
            ProcessChange.Stop -> reading.copy(status = ProcessStatus.STOPPED)
            is ProcessChange.Shift -> shift(change.steps)
        }
        val emitted = consequences(cause, next)
        return SituationClock(
            plan,
            next,
            buildList {
                addAll(facts)
                addAll(emitted)
            },
            buildMap {
                putAll(applied)
                put(cause, event)
            },
        )
    }

    private fun shift(steps: Int): ClockReading {
        val value = (reading.value.toLong() + steps).coerceIn(0L, plan.capacity.toLong()).toInt()
        val status = if (value == plan.capacity) ProcessStatus.COMPLETED else ProcessStatus.ACTIVE
        return ClockReading(value, plan.capacity, status)
    }

    private fun consequences(cause: TurnId, next: ClockReading): List<ProcessResult> {
        val fresh = plan.milestones.filter { mark ->
            mark.at > reading.value && mark.at <= next.value && facts.none { it.fact == mark.fact }
        }.map { it.fact }
        val effects = if (next.status == ProcessStatus.COMPLETED) fresh + plan.consequence else fresh
        return effects.map { ProcessResult(plan.id, cause, it) }
    }
}
