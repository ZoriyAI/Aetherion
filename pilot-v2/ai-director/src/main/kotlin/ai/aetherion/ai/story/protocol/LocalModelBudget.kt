package ai.aetherion.ai

import java.io.InterruptedIOException
import java.net.SocketTimeoutException

/**
 * Monotonic inference budget shared by the first POST and its single retry. Ordinary roles also
 * charge readiness to this clock. Short extraction reserves only the actual, bounded readiness wait.
 */
internal class LocalModelBudget(
    private val limitMs: Int,
    private val started: Long = System.nanoTime(),
    private val separateReadiness: Boolean = false,
) {
    fun remaining(): Int {
        checkModelCancellation()
        val nanos = limitMs * 1_000_000L - (System.nanoTime() - started)
        if (nanos <= 0) throw SocketTimeoutException("Local model deadline exhausted")
        return ((nanos + 999_999) / 1_000_000).toInt()
    }

    /**
     * Only a completed readiness check can return a retry deadline. No new inference budget is granted.
     * Late responses, wrong model identity or cancellation cannot reopen an expired request.
     */
    fun afterReadiness(recoveryMs: Int, probe: (LocalModelBudget) -> Boolean): LocalModelBudget? {
        val activeLeft = remaining()
        val allowance = if (separateReadiness) recoveryMs else minOf(activeLeft, recoveryMs)
        val window = LocalModelBudget(allowance)
        if (!probe(window)) return null
        val waited = System.nanoTime() - window.started
        window.remaining()
        return if (separateReadiness) LocalModelBudget(limitMs, started + waited) else this
    }

    fun pause(delayMs: Int = 250) {
        try {
            Thread.sleep(minOf(delayMs, remaining()).toLong())
        } catch (failure: InterruptedException) {
            Thread.currentThread().interrupt()
            throw InterruptedIOException("Local model operation cancelled").also { it.initCause(failure) }
        }
    }
}

/** Cancellation is checked without clearing the flag and can never authorize a transport retry. */
internal fun checkModelCancellation() {
    if (Thread.currentThread().isInterrupted) throw InterruptedIOException("Local model operation cancelled")
}

/** Absent/zero preserves a single transport dispatch; invalid opt-in configuration is rejected explicitly. */
internal fun modelRecoveryMillis(raw: String?): Int {
    if (raw == null) return 0
    require(raw.matches(Regex("0|[1-9][0-9]{0,5}"))) { "Invalid local model recovery budget" }
    return requireNotNull(raw.toIntOrNull()?.takeIf { it in 0..120000 }) { "Invalid local model recovery budget" }
}
