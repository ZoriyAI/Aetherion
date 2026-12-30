package ai.aetherion.server

/** Record only concrete, visible changes. Neither a declared intention nor the mere opening of combat counts. */
internal fun CampaignSessionV2.collectGrowthEvidence(previous: CampaignSessionV2?, verb: CampaignVerb): CampaignSessionV2 {
    if (previous == null || verb !in evidenceCommands) return this
    val position = newPublicOutcome(previous) ?: return this
    val ledger = growth ?: CampaignGrowth()
    if (ledger.evidence != null) return collectNextOutcome(ledger, position)
    if (position in ledger.pending) return this
    return copy(growth = ledger.copy(pending = ledger.pending + position))
}

private fun CampaignSessionV2.collectNextOutcome(ledger: CampaignGrowth, position: Int): CampaignSessionV2 {
    val step = LaterMilestone.forTable(ledger) ?: return this
    val window = step.window(ledger) ?: MilestoneWindow()
    if (position <= ledger.latestEvidence() || position in window.pending) return this
    return copy(growth = step.replace(ledger, window.copy(pending = window.pending + position)))
}

private fun CampaignSessionV2.newPublicOutcome(previous: CampaignSessionV2): Int? {
    val history = base.story.history
    val index = history.lastIndex
    if (index < 0 || history.last() == previous.base.story.history.getOrNull(index)) return null
    if (history.last().hero.kind != MoveKind.FREE || index in privateStoryPositions()) return null
    if (history.last().gm.kind != NarrationKind.SCENE) return null
    if (remarks.orEmpty().any { it.position == index }) return null
    return index
}

private val evidenceCommands = setOf(
    CampaignVerb.SPEAK,
    CampaignVerb.ROLL,
    CampaignVerb.TACTICAL_MIND,
    CampaignVerb.BARDIC_DECISION,
    CampaignVerb.BATTLE,
    CampaignVerb.REACT,
    CampaignVerb.NPC_STEP,
)
