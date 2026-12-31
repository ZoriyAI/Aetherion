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

/** Adds only this campaign's persisted table boundary; no event scan or observer state is needed. */
internal fun CampaignSessionV2.includeSessionContext(tree: ObjectNode) {
    val boundary = sessionContext ?: return
    tree.set<ObjectNode>("sessionContext", trialJson.valueToTree(boundary))
    // Private questions do not enter public chronology. Only attest the current seat's immediate answer.
    if (boundary.continuedAtRevision == base.revision && base.phase == CampaignPhase.PLAY && base.answer?.kind == NarrationKind.ANSWER) {
        tree.put("answeredBeforeBreak", true)
    }
}
