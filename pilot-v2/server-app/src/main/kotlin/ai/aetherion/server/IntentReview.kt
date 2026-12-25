package ai.aetherion.server

import ai.aetherion.ai.IntentPort
import ai.aetherion.ai.IntentResult
import ai.aetherion.ai.NetworkntIntentAdapter
import ai.aetherion.ai.Proposal
import ai.aetherion.ai.Refusal
import ai.aetherion.ai.SpeechSource
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.TurnId
import java.nio.file.Files
import java.nio.file.Path

@JvmRecord
internal data class RecordedSpeech(val turn: String, val words: String)

internal fun SituationTrial.review(source: SpeechSource, json: String, port: IntentPort): IntentResult {
    val state = read(source.campaign)
    return when {
        state.version != source.version || state.recorded(source.turn) -> IntentResult.Rejected(Refusal.STALE)
        state.draft.heroes.none { it.seat == source.seat.raw } -> IntentResult.Rejected(Refusal.NOT_SEATED)
        else -> port.decode(json, source)
    }
}

internal fun reviewConsole(trial: SituationTrial, id: CampaignId, args: Array<String>) {
    require(args.size == 9)
    val speech = trialInput<RecordedSpeech>(args[7])
    val source = SpeechSource(id, ActorId(args[6]), TurnId(speech.turn), args[5].toLong(), speech.words)
    val file = Path.of(args[8])
    val result = if (Files.size(file) > 65536) {
        IntentResult.Rejected(Refusal.SIZE)
    } else {
        trial.review(source, Files.readString(file), NetworkntIntentAdapter())
    }
    println(result.receipt())
}

private fun IntentResult.receipt(): String = when (this) {
    is IntentResult.Rejected -> "REJECTED ${reason.name}"
    is IntentResult.Review -> when (val candidate = proposal) {
        Proposal.Question -> "QUESTION"
        Proposal.Discussion -> "DISCUSSION"
        Proposal.CancelRequest -> "CANCEL_REQUEST"
        is Proposal.Clarify -> "CLARIFY"
        is Proposal.AwaitConfirmation -> "AWAIT_CONFIRMATION ${candidate.verb.name}"
    }
}
