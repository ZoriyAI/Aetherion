package ai.aetherion.server

import ai.aetherion.domain.CommissionDurations

/**
 * Read-only scheduling for the GM. Only the active client's hires can be addressed.
 * A schedule is scoped to one revision. Confirmation and restore must build a new one.
 * No planner can assign a recipient, alter a contract or advance the world clock.
 */
internal interface CommissionPlanner {
    val revision: Long
    val minute: Long
    fun window(hire: String): WorkWindow?
    fun available(): Map<String, Worker>
}

/** Unavailable people and their reasons remain private to the planner, never part of a GM option. */
internal enum class WorkBarrier { ELSEWHERE, EXPIRED, BUSY }

/** Durations are alternatives for this one agreement, not interchangeable across workers. */
internal class WorkWindow(val worker: Worker, val remaining: Long, val barrier: WorkBarrier?) {
    val minutes: List<Int> = if (barrier == null) CommissionDurations.fitting(remaining) else emptyList()

    fun allows(duration: Int) = duration in minutes
}

/**
 * Local jobs start now. The current place, clock, ownership and unsigned work receipts
 * determine availability. There is no inference from a provider's name, work or equipment.
 */
internal class LocalCommissionPlanner(game: CampaignSessionV2) : CommissionPlanner {
    override val revision = game.base.revision
    override val minute = game.minute
    private val place = game.here()
    private val busy = game.commissions?.let { book ->
        book.orders.filterNot { it.key() in book.results }.map { it.task.hire }.toSet()
    }.orEmpty()
    private val windows = game.providers().filterValues { it.entry.client == game.base.active }
        .mapValues { (hire, worker) -> assess(hire, worker) }

    private fun assess(hire: String, worker: Worker): WorkWindow {
        val remaining = worker.contract.remaining(minute)
        val barrier = when {
            worker.entry.place != place -> WorkBarrier.ELSEWHERE
            remaining <= 0 -> WorkBarrier.EXPIRED
            hire in busy -> WorkBarrier.BUSY
            else -> null
        }
        return WorkWindow(worker, remaining, barrier)
    }

    override fun window(hire: String) = windows[hire]

    override fun available() = windows.filterValues { it.minutes.isNotEmpty() }.mapValues { it.value.worker }
}
