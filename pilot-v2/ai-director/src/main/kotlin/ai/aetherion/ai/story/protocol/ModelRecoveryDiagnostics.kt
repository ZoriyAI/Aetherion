package ai.aetherion.ai

import java.util.concurrent.atomic.AtomicLong

/**
 * Composed by [LocalModelRecovery] solely to measure dispatched stages and emit bounded snapshots.
 * This owner cannot authorize retries or alter [LocalModelBudget]. Neither diagnostic callback may change
 * a transport result: callback failures are intentionally contained here, outside request error handling.
 */
internal class ModelRecoveryDiagnostics(
    private val report: (ModelRecoveryEvent) -> Unit,
    private val diagnose: (ModelRecoveryDiagnostic) -> Unit,
) {
    private val requestId = identities.incrementAndGet()
    private var firstFailure: ModelRecoveryFailure? = null
    private var firstStarted: Long? = null
    private var firstPostMs: Long? = null
    private var readinessStarted: Long? = null
    private var readinessMs: Long? = null
    private var readinessPolls = 0
    private var readinessOutcome: ModelReadinessOutcome? = null
    private var retryStarted: Long? = null
    private var retryMs: Long? = null

    fun firstFailed(failure: Throwable) {
        firstFailure = modelRecoveryFailure(failure)
    }

    fun postStarted(retry: Boolean) {
        if (retry) retryStarted = System.nanoTime() else firstStarted = System.nanoTime()
    }

    fun postFinished(retry: Boolean) {
        if (retry) retryMs = elapsed(retryStarted) else firstPostMs = elapsed(firstStarted)
    }

    fun readinessStarted() {
        readinessStarted = System.nanoTime()
    }

    fun probeDispatched() {
        readinessPolls++
    }

    fun readinessFinished(outcome: ModelReadinessOutcome) {
        readinessMs = elapsed(readinessStarted)
        readinessOutcome = outcome
    }

    /** Exactly one terminal record preserves both the first transport evidence and the final operation failure. */
    fun failed(failure: Throwable) {
        val finalFailure = modelRecoveryFailure(failure)
        if (firstFailure == null) firstFailure = finalFailure
        val event = if (finalFailure.reason ==
            ModelRecoveryReason.CANCELLED
        ) {
            ModelRecoveryEvent.CANCELLED
        } else {
            ModelRecoveryEvent.UNAVAILABLE
        }
        emit(event, finalFailure)
    }

    /**
     * No request retry, fallback output or recursive logger is permitted when a sink fails.
     * Each sink is independent, so one failed observer cannot suppress the other or the terminal result.
     */
    fun emit(event: ModelRecoveryEvent, finalFailure: ModelRecoveryFailure? = null) {
        val sample = ModelRecoveryDiagnostic(
            requestId, event, firstFailure, finalFailure, firstPostMs, readinessMs, readinessPolls, readinessOutcome, retryMs,
        )
        runCatching { report(event) }
        runCatching { diagnose(sample) }
    }

    private fun elapsed(started: Long?): Long? = started?.let { (System.nanoTime() - it) / 1_000_000 }

    companion object {
        private val identities = AtomicLong()
    }
}
