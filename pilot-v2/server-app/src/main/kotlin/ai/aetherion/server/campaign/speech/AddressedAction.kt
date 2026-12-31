package ai.aetherion.server

/** Keep only a seat while a declared action is pending. Reuse the existing request, never duplicate its words. */
private fun CampaignSessionV2.openRequest(): HeroLine? = when {
    activity == ActivityKind.WALK -> journey?.walk?.request
    base.plan != null || activity in publicActivities -> base.pending
    else -> null
}

internal fun CampaignSessionV2.validatePendingAddress() {
    val seat = pendingAddress ?: return
    val request = requireNotNull(openRequest())
    require(CompanionSpeech.actionSeat(this, request, clarification = true) == seat)
}

/** Only a settled public exchange can carry a second meaning. Neither a prompt nor a retry creates a message. */
internal fun CampaignSessionV2.retainAddress(previous: CampaignSessionV2?, verb: CampaignVerb): CampaignSessionV2 {
    if (previous == null) return this
    val next = updatePendingAddress(previous, verb)
    val position = base.story.history.lastIndex
    if (position != previous.base.story.history.size || remarks?.lastOrNull()?.position == position) return next
    if (position in privateStoryPositions()) return next
    val recipient = previous.settledRecipient(verb, base.story.history.last().hero) ?: return next
    val address = PublicRemark(position, source = null, addressedTo = recipient, withAction = true)
    return next.copy(remarks = remarks.orEmpty() + address)
}

private fun CampaignSessionV2.updatePendingAddress(previous: CampaignSessionV2, verb: CampaignVerb): CampaignSessionV2 {
    val request = openRequest()
    val prior = previous.openRequest()
    val seat = when {
        request == null -> null
        request == prior -> previous.pendingAddress
        verb == CampaignVerb.SPEAK -> CompanionSpeech.actionSeat(previous, request, previous.hasPendingSpeech())
        else -> null
    }
    return if (seat == pendingAddress) this else copy(pendingAddress = seat)
}

private fun CampaignSessionV2.settledRecipient(verb: CampaignVerb, line: HeroLine): String? = when {
    verb == CampaignVerb.SPEAK -> CompanionSpeech.actionSeat(this, line, hasPendingSpeech())
    verb in completions && openRequest() == line -> pendingAddress ?: CompanionSpeech.actionSeat(this, line, clarification = false)
    else -> null
}

/** An opening for a reply, not proof that the next player accepts or even follows the proposal. */
@JvmRecord
internal data class IncomingCompanion(val speaker: String, val recipient: String, val words: String, val withAction: Boolean)

/** Resolve positions against the unfiltered history. A later private turn must not revive an earlier invitation. */
internal fun CampaignSessionV2.incomingCompanion(): IncomingCompanion? {
    val last = remarks?.lastOrNull() ?: return null
    if (base.phase != CampaignPhase.PLAY || last.addressedTo != base.active) return null
    if (last.position != base.story.history.lastIndex || last.position in privateStoryPositions()) return null
    if (!betweenDecisions() && !hasPendingSpeech()) return null
    val line = base.story.history.last().hero
    return IncomingCompanion(line.seat, base.active, line.words, last.withAction == true)
}

/** Only the phone's open sheet may project the speaker. The text is already in the public exchange. */
internal fun CampaignSessionV2.sharedAddress(view: Map<String, Any?>): Map<String, String> {
    val incoming = incomingCompanion() ?: return emptyMap()
    if (view["sheet"] == null || !betweenDecisions()) return emptyMap()
    if (blockingFields.any { view[it] != null }) return emptyMap()
    return mapOf("addressedBy" to incoming.speaker)
}

private val publicActivities = setOf(ActivityKind.SHORT, ActivityKind.LONG, ActivityKind.WALK)
private val completions = setOf(CampaignVerb.CONFIRM, CampaignVerb.ROLL, CampaignVerb.TACTICAL_MIND, CampaignVerb.BARDIC_DECISION)
private val blockingFields = setOf("answer", "battle", "plan", "tacticalMind", "bardicOffer", "ruleAnswer", "lastRoll", "actionTerm")
