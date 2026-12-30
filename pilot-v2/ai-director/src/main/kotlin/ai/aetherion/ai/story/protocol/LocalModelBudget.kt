package ai.aetherion.ai

import java.io.InterruptedIOException
import java.net.SocketTimeoutException

/** One monotonic deadline shared by inference, readiness and retry. It never extends the role's original timeout. */
internal class LocalModelBudget(private val limitMs: Int, private val started: Long = System.nanoTime()) {
    fun remaining(): Int {
        checkModelCancellation()
        val nanos = limitMs * 1_000_000L - (System.nanoTime() - started)
        if (nanos <= 0) throw SocketTimeoutException("Local model deadline exhausted")
        return ((nanos + 999_999) / 1_000_000).toInt()
    }

    fun pause() {
        try {
            Thread.sleep(minOf(250, remaining()).toLong())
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
