package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.core.JsonProcessingException

/** Only decode a model proposal here. Player input and mechanical validation stay outside. */
internal inline fun <T> modelOutput(decode: () -> T): T = try {
    decode()
} catch (failure: JsonProcessingException) {
    throw StorageFailure.Unavailable("Malformed model response", ProposalFailure(failure))
} catch (failure: IllegalArgumentException) {
    throw StorageFailure.Unavailable("Invalid model proposal", ProposalFailure(failure))
}
