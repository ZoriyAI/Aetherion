package ai.aetherion.ai

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.TurnId

/** Supplied by the host. The model cannot select a campaign, seat, version or utterance. */
data class SpeechSource(val campaign: CampaignId, val seat: ActorId, val turn: TurnId, val version: Long, val words: String) {
    init {
        require(version >= 0 && words.isNotBlank() && words.codePointCount(0, words.length) <= 512)
    }
}

enum class IntentVerb { MOVE, ATTACK, TALK, SEARCH, HIDE, OTHER }

sealed interface Proposal {
    data object Question : Proposal
    data object Discussion : Proposal
    data object CancelRequest : Proposal
    data class Clarify(val question: String) : Proposal
    data class AwaitConfirmation(val verb: IntentVerb, val direction: String?, val target: String?, val method: String?) : Proposal
}

enum class Refusal { SIZE, MALFORMED, SCHEMA, SOURCE, STALE, NOT_SEATED }

sealed interface IntentResult {
    data class Rejected(val reason: Refusal) : IntentResult
    data class Review(val source: SpeechSource, val proposal: Proposal, val confidence: Double?) : IntentResult
}

fun interface IntentPort {
    fun decode(json: String, source: SpeechSource): IntentResult
}
