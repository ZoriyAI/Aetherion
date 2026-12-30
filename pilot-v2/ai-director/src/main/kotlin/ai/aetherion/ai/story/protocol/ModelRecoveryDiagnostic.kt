package ai.aetherion.ai

import com.fasterxml.jackson.core.JsonProcessingException
import java.io.EOFException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.http.HttpTimeoutException

/** Closed transport transitions retain the existing event contract used by [LocalModelRecovery]. */
internal enum class ModelRecoveryEvent { WAITING, RETRYING, RECOVERED, UNAVAILABLE, CANCELLED }

/** Evidence describes the observed failure; HTTP_STATUS never asserts that the provider process crashed. */
internal enum class ModelRecoveryReason {
    HTTP_STATUS,
    CONNECT_REFUSED,
    CONNECTION_RESET,
    EOF,
    DEADLINE,
    CANCELLED,
    INVALID_RESPONSE,
    UNKNOWN,
}

/** Readiness exhaustion is separate from the original POST failure that must still be propagated to callers. */
internal enum class ModelReadinessOutcome { READY, DEADLINE, FAILED, CANCELLED }

/** Only a closed code and a known HTTP status cross the diagnostic boundary; no Throwable is retained. */
internal data class ModelRecoveryFailure(val reason: ModelRecoveryReason, val status: Int? = null)

/**
 * Immutable per-request evidence from [ModelRecoveryDiagnostics]. Milliseconds use monotonic wall time;
 * null means a stage has not finished or was never dispatched. Polls count submitted readiness GETs only.
 * The process-local numeric identity correlates at most three records without exposing campaign identity.
 */
internal data class ModelRecoveryDiagnostic(
    val requestId: Long,
    val event: ModelRecoveryEvent,
    val firstFailure: ModelRecoveryFailure?,
    val finalFailure: ModelRecoveryFailure?,
    val firstPostMs: Long?,
    val readinessMs: Long?,
    val readinessPolls: Int,
    val readinessOutcome: ModelReadinessOutcome?,
    val retryMs: Long?,
)

/** Bounded cause inspection preserves only recognized evidence, never arbitrary exception messages. */
internal fun modelRecoveryFailure(failure: Throwable): ModelRecoveryFailure {
    val causes = generateSequence(failure) { it.cause }.take(8)
    return causes.firstNotNullOfOrNull(::recognizedFailure) ?: ModelRecoveryFailure(ModelRecoveryReason.UNKNOWN)
}

private fun recognizedFailure(cause: Throwable): ModelRecoveryFailure? = when (cause) {
    is LocalModelStatus -> ModelRecoveryFailure(ModelRecoveryReason.HTTP_STATUS, cause.status)
    is HttpTimeoutException, is SocketTimeoutException -> ModelRecoveryFailure(ModelRecoveryReason.DEADLINE)
    is InterruptedIOException -> ModelRecoveryFailure(ModelRecoveryReason.CANCELLED)
    is ConnectException -> ModelRecoveryFailure(ModelRecoveryReason.CONNECT_REFUSED)
    is EOFException -> ModelRecoveryFailure(ModelRecoveryReason.EOF)
    is SocketException -> resetFailure(cause)
    is IllegalArgumentException, is JsonProcessingException -> ModelRecoveryFailure(ModelRecoveryReason.INVALID_RESPONSE)
    else -> null
}

/** Match only the same explicit reset evidence as recovery policy; unknown socket errors remain unknown. */
private fun resetFailure(failure: SocketException): ModelRecoveryFailure? =
    if (failure.message in setOf("Connection reset", "Connection reset by peer")) {
        ModelRecoveryFailure(ModelRecoveryReason.CONNECTION_RESET)
    } else {
        null
    }

/** The existing JDK logger receives bounded fields only. Its failure is isolated by [ModelRecoveryDiagnostics.emit]. */
internal fun reportModelRecovery(sample: ModelRecoveryDiagnostic) {
    val level = when (sample.event) {
        ModelRecoveryEvent.WAITING -> System.Logger.Level.WARNING
        ModelRecoveryEvent.UNAVAILABLE -> System.Logger.Level.ERROR
        else -> System.Logger.Level.INFO
    }
    System.getLogger(LocalModelRecovery::class.java.name).log(level, modelRecoveryLog(sample))
}

/** One formatter owns the complete operator allowlist; it never receives a request, model, URI or raw error. */
internal fun modelRecoveryLog(sample: ModelRecoveryDiagnostic): String =
    "component=model_transport stage=recovery request_id=${sample.requestId} reason=${sample.event} " +
        "first_reason=${sample.firstFailure?.reason ?: "NONE"} first_status=${sample.firstFailure?.status} " +
        "final_reason=${sample.finalFailure?.reason ?: "NONE"} final_status=${sample.finalFailure?.status} " +
        "first_post_ms=${sample.firstPostMs} readiness_ms=${sample.readinessMs} readiness_polls=${sample.readinessPolls} " +
        "readiness_outcome=${sample.readinessOutcome} retry_ms=${sample.retryMs}"
