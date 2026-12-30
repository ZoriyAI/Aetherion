package ai.aetherion.ai

import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.ObjectMapper
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.http.HttpTimeoutException

/** Closed diagnostics describe actual recovery, never request data or provider error bodies. */
internal enum class ModelRecoveryEvent { WAITING, RETRYING, RECOVERED, UNAVAILABLE, CANCELLED }

/**
 * Request-scoped recovery, common to all roles. Only an unfinished inference request can be resubmitted once.
 * Readiness is the same authorized loopback's advertised exact model ID, inside both recovery and role deadlines.
 * This object knows neither campaign commands nor persistence, and always reuses the original payload bytes.
 */
internal class LocalModelRecovery(
    private val address: URI,
    private val model: String,
    private val authorization: String?,
    private val recoveryMs: Int,
    private val budget: LocalModelBudget,
    private val report: (ModelRecoveryEvent) -> Unit = ::reportModelRecovery,
) {
    var retries = 0
        private set

    fun execute(payload: ByteArray): ByteArray {
        val first = try {
            return attempt(payload)
        } catch (failure: IOException) {
            if (recoveryMs == 0 || !temporary(failure)) {
                reportFailure(failure)
                throw failure
            }
            failure
        }
        return restore(first, payload)
    }

    private fun restore(first: IOException, payload: ByteArray): ByteArray = try {
        report(ModelRecoveryEvent.WAITING)
        val retryBudget = ready() ?: throw first
        checkModelCancellation()
        attempt(payload, retryBudget).also { report(ModelRecoveryEvent.RECOVERED) }
    } catch (failure: IOException) {
        reportFailure(failure)
        throw failure
    }

    private fun reportFailure(failure: IOException) {
        val cancelled = failure is InterruptedIOException && failure !is SocketTimeoutException
        report(if (cancelled) ModelRecoveryEvent.CANCELLED else ModelRecoveryEvent.UNAVAILABLE)
    }

    private fun attempt(payload: ByteArray, retryBudget: LocalModelBudget? = null) =
        LocalModelHttp.exchange(address, payload, authorization, (retryBudget ?: budget).remaining()) {
            if (retryBudget != null) {
                retries = 1
                report(ModelRecoveryEvent.RETRYING)
            }
        }

    private fun ready(): LocalModelBudget? = try {
        budget.afterReadiness(recoveryMs, ::waitForModel)
    } catch (_: SocketTimeoutException) {
        null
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

    private fun probe(timeout: Int): Boolean = try {
        val bytes = LocalModelHttp.exchange(address.resolve("/v1/models"), null, authorization, timeout)
        val models = ObjectMapper().readTree(bytes).required("data")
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
}

/** Recovery diagnostics use closed enum codes and carry no body, authorization, model name or host path. */
private fun reportModelRecovery(event: ModelRecoveryEvent) {
    val level = when (event) {
        ModelRecoveryEvent.WAITING -> System.Logger.Level.WARNING
        ModelRecoveryEvent.UNAVAILABLE -> System.Logger.Level.ERROR
        else -> System.Logger.Level.INFO
    }
    System.getLogger(LocalModelRecovery::class.java.name).log(level, "component=model_transport stage=recovery reason=$event")
}
