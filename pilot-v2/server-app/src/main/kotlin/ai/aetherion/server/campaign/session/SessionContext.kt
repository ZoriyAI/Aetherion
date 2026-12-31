package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Compact evidence of the last accepted out-of-game continuation, owned by [TurnDispatcher].
 * Neither a process restart nor absent story exchanges establish this fact. The revision and
 * world minute identify its accepted boundary without exposing private speech or wall-clock time.
 */
@JvmRecord
internal data class SessionContext(val continuedAtRevision: Long, val worldMinute: Long) {
    init {
        require(continuedAtRevision > 0 && worldMinute >= 0)
    }

    fun validate(state: CampaignSessionV2) {
        require(continuedAtRevision <= state.base.revision && worldMinute <= state.minute)
    }
}

/**
 * Adds this campaign's table boundary to a GM request. Only the active seat's immediate QUESTION
 * may quote its displayed ANSWER: [Narration] already bounds reply by [PUBLIC_LINE_LIMIT]. The
 * quote carries no player words, development, journal scan or new persisted state; passing the
 * phone or accepting another revision closes this window. Classification never calls this owner.
 */
internal fun CampaignSessionV2.includeSessionContext(tree: ObjectNode, line: HeroLine) {
    val boundary = sessionContext ?: return includeSeatReply(tree, line)
    tree.set<ObjectNode>("sessionContext", trialJson.valueToTree(boundary))
    // Private questions do not enter public chronology. Only attest the current seat's immediate answer.
    if (boundary.continuedAtRevision == base.revision &&
        base.phase == CampaignPhase.PLAY &&
        line.kind == MoveKind.QUESTION &&
        line.seat == base.active &&
        base.answer?.kind == NarrationKind.ANSWER
    ) {
        tree.put("answeredBeforeBreak", true)
        tree.putObject("priorAnswerBeforeBreak").put("reply", base.answer.reply)
    } else {
        includeSeatReply(tree, line)
    }
}
