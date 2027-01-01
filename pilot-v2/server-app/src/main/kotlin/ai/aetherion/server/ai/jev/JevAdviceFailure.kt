package ai.aetherion.server

import com.fasterxml.jackson.core.JsonProcessingException
import java.io.IOException
import java.util.concurrent.TimeoutException

/** Closed operation identities for optional advice recovery; no provider data enters the diagnostic vocabulary. */
internal enum class JevAdviceBoundary { SCENARIO, WORLD_CHOICE, CONSOLE }

/**
 * Reports a recoverable optional-advice failure without exception text, request data, provider output or stack traces.
 * [JevAdvisor] and world choice preserve their original context/baseline. Cancellation retains the interrupt flag.
 * Diagnostics are best effort: an unavailable logger cannot prevent recovery or replay a GM call.
 */
internal fun jevAdviceUnavailable(
    boundary: JevAdviceBoundary,
    failure: Exception,
    sink: (String) -> Unit = { System.getLogger("ai.aetherion.server.JevAdvisor").log(System.Logger.Level.WARNING, it) },
) {
    val reason = when (failure) {
        is InterruptedException -> "INTERRUPTED".also { Thread.currentThread().interrupt() }
        is TimeoutException -> "TIMEOUT"
        is JsonProcessingException -> "INVALID_RESPONSE"
        is IOException -> "IO_FAILURE"
        is IllegalArgumentException, is IllegalStateException -> "INVALID_RESPONSE"
        else -> "UNKNOWN"
    }
    runCatching {
        sink("JEV_ADVICE stage=$boundary reason=$reason attempt=1 outcome=original_context")
    }
}
