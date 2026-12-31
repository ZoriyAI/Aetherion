package ai.aetherion.server

import ai.aetherion.ai.MissingResidentRoles
import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.core.JsonProcessingException
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.sql.SQLException

/** Mark a rejected proposal without interpreting an exception message or a player's input. */
internal class ProposalFailure(cause: Exception) : RuntimeException(cause)

/** A second invalid narration has a closed reason even when detailed attempt metrics are off. */
internal class RejectedNarration(val issue: NarrationIssue) : IllegalArgumentException()

/** One instance per command, including each frame of a long-lived JVM. No conversation state survives it. */
internal class CampaignDiagnostic(private val emit: (String) -> Unit = { System.err.println(it) }) {
    private var lastRole: StoryRole? = null

    /** Preserve the Architect's repair signal. Other provider failures have no proposal to regenerate. */
    fun story(port: StoryPort) = StoryPort { role, context ->
        lastRole = role
        try {
            port.propose(role, context)
        } catch (invalid: MissingResidentRoles) {
            throw invalid
        } catch (failure: Exception) {
            throw StorageFailure.Unavailable("Story service unavailable", ProviderFailure(failure))
        }
    }

    /** Only fixed codes cross stderr. The last role is context, never a conclusion about storage failures. */
    fun unavailable(failure: Exception) {
        val code = when (val cause = failure.cause) {
            is ProviderFailure -> providerCode(cause.cause)
            is ProposalFailure -> when (val problem = cause.cause) {
                is RejectedNarration -> "NARRATION_${problem.issue.name}"
                is JsonProcessingException -> "PROPOSAL_JSON"
                else -> "PROPOSAL_REJECTED"
            }
            is TravelClockOverflow -> "TRAVEL_CLOCK_OVERFLOW"
            else -> otherCode(failure)
        }
        runCatching { emit("CAMPAIGN_FAILURE reason=$code lastRole=${lastRole?.name ?: "NONE"}") }
    }

    private fun providerCode(cause: Throwable?) = when (cause) {
        is SocketTimeoutException -> "PROVIDER_TIMEOUT"
        is ConnectException -> "PROVIDER_CONNECT"
        is JsonProcessingException, is IllegalArgumentException, is NoSuchElementException -> "PROVIDER_RESPONSE"
        is IOException -> "PROVIDER_IO"
        else -> "PROVIDER_FAILURE"
    }

    private fun otherCode(failure: Exception) = when {
        failure is RecordedRollMismatch -> "DICE_REPLAY"
        failure is StorageFailure.Integrity -> "INTEGRITY"
        failure is SQLException || failure.cause is SQLException -> "DATABASE"
        failure is IOException || failure.cause is IOException -> "IO"
        failure is StorageFailure.Unavailable -> "UNAVAILABLE"
        else -> "UNEXPECTED"
    }

    private class ProviderFailure(cause: Exception) : RuntimeException(cause)
}
