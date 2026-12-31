package ai.aetherion.ai

import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.ObjectReader
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.http.HttpTimeoutException

/**
 * Request-scoped recovery, common to all roles. Only an unfinished inference request can be resubmitted once.
 * Readiness is the same authorized loopback's advertised exact model ID, inside both recovery and role deadlines.
 * This object knows neither campaign commands nor persistence, and always reuses the original payload bytes.
 * Only the immutable Jackson reader is shared; parsed documents, model identity and recovery state stay request-scoped.
 */
internal class LocalModelRecovery(
    private val address: URI,
    private val model: String,
    private val authorization: String?,
    private val recoveryMs: Int,
    private val budget: LocalModelBudget,
    report: (ModelRecoveryEvent) -> Unit = {},
    diagnose: (ModelRecoveryDiagnostic) -> Unit = ::reportModelRecovery,
) {
    private val diagnostics = ModelRecoveryDiagnostics(report, diagnose)
    var retries = 0
        private set

    /** This boundary owns the terminal diagnostic and rethrows the original failure without changing its contract. */
    fun execute(payload: ByteArray): ByteArray = try {
        executeWithRecovery(payload)
    } catch (failure: Exception) {
        diagnostics.failed(failure)
        throw failure
    }

    private fun executeWithRecovery(payload: ByteArray): ByteArray {
        val first = try {
            return attempt(payload)
        } catch (failure: IOException) {
            diagnostics.firstFailed(failure)
            if (recoveryMs == 0 || !temporary(failure)) throw failure
            failure
        }
        diagnostics.emit(ModelRecoveryEvent.WAITING)
        val retryBudget = ready() ?: throw first
        checkModelCancellation()
        return attempt(payload, retryBudget).also { diagnostics.emit(ModelRecoveryEvent.RECOVERED) }
    }

    /** Timings cover dispatched HTTP work, including a failed whole-body wait; absent dispatch stays unknown. */
    private fun attempt(payload: ByteArray, retryBudget: LocalModelBudget? = null): ByteArray = try {
        LocalModelHttp.exchange(address, payload, authorization, (retryBudget ?: budget).remaining()) {
            diagnostics.postStarted(retryBudget != null)
            if (retryBudget != null) {
                retries = 1
                diagnostics.emit(ModelRecoveryEvent.RETRYING)
            }
        }
    } finally {
        diagnostics.postFinished(retryBudget != null)
    }

    /** Readiness wall time includes GETs, confirmation pauses and exhausted waits, without extending any budget. */
    private fun ready(): LocalModelBudget? {
        diagnostics.readinessStarted()
        var outcome = ModelReadinessOutcome.FAILED
        return try {
            budget.afterReadiness(recoveryMs, ::waitForModel).also {
                outcome = if (it == null) ModelReadinessOutcome.DEADLINE else ModelReadinessOutcome.READY
            }
        } catch (_: SocketTimeoutException) {
            outcome = ModelReadinessOutcome.DEADLINE
            null
        } catch (failure: InterruptedIOException) {
            outcome = ModelReadinessOutcome.CANCELLED
            throw failure
        } finally {
            diagnostics.readinessFinished(outcome)
        }
    }

    /** A shutting-down provider may still advertise its identity once after cancelling a request. */
    private fun waitForModel(window: LocalModelBudget): Boolean {
        val confirmationMs = (window.remaining() / 4).coerceIn(1, 1000)
        var previousMatch = false
        while (window.remaining() > 0) {
            val matches = probe(minOf(2000, window.remaining()))
            if (previousMatch && matches) return true
            previousMatch = matches
            window.pause(if (matches) confirmationMs else 250)
        }
        return false
    }

    /** Each bounded response is parsed afresh; the shared reader never caches readiness or a requested model identity. */
    private fun probe(timeout: Int): Boolean = try {
        val bytes = LocalModelHttp.exchange(address.resolve("/v1/models"), null, authorization, timeout) {
            diagnostics.probeDispatched()
        }
        val models = readinessJson.readTree(bytes).required("data")
        require(models.isArray && models.size() <= 128)
        require(models.all { it.path("id").isTextual })
        models.any { it.path("id").textValue() == model }
    } catch (failure: IOException) {
        if (failure is JsonProcessingException) throw IOException("Local model readiness response rejected", failure)
        if (!temporary(failure) && failure !is HttpTimeoutException && failure !is SocketTimeoutException) throw failure
        false
    } catch (failure: IllegalArgumentException) {
        throw IOException("Local model readiness response rejected", failure)
    }

    private fun temporary(failure: IOException): Boolean = generateSequence<Throwable>(failure) { it.cause }.take(8).any {
        when (it) {
            is LocalModelStatus -> it.status in setOf(500, 502, 503, 504)
            is ConnectException, is EOFException -> true
            is SocketException -> it.message in setOf("Connection reset", "Connection reset by peer")
            else -> false
        }
    }

    private companion object {
        /** Reuses Jackson's parsing configuration and caches without retaining any provider response or model selection. */
        val readinessJson: ObjectReader = ObjectMapper().reader()
    }
}
