package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent

internal fun timelineEvidence(
    event: CampaignEvent,
    before: CampaignSessionV2?,
    after: CampaignSessionV2,
    objectKey: String?,
): Map<String, Any?> {
    val baseline = event.verb == "IMPORT" || before == null
    return mapOf(
        "levelChanges" to if (baseline) emptyList() else timelineLevelChanges(requireNotNull(before), after, objectKey),
        "encounters" to if (baseline) emptyList() else timelineEncounters(requireNotNull(before), after, objectKey),
        "jobs" to if (baseline) emptyList() else timelineJobs(requireNotNull(before), after, objectKey),
    )
}

/** The persisted gain is the proof. This reader does not recompute character levels or award XP. */
private fun timelineLevelChanges(before: CampaignSessionV2, after: CampaignSessionV2, key: String?): List<Map<String, Any?>> =
    after.growth?.gains.orEmpty().mapNotNull { (seat, gain) ->
        val old = before.growth?.gains?.get(seat)
        if (old == gain || key != null && key != "hero:$seat") return@mapNotNull null
        val award = levelFor(old) != levelFor(gain)
        val evidence = levelEvidence(after.growth, gain, award)
        mapOf(
            "hero" to "hero:$seat",
            "type" to if (award) "LEVEL_GAIN_AWARDED" else "LEVEL_GAIN_UPDATED",
            "levelBefore" to levelFor(old).value,
            "levelAfter" to levelFor(gain).value,
            "receiptBefore" to old,
            "receiptAfter" to gain,
            "evidencePosition" to evidence?.plus(1),
            "revision" to after.base.revision,
        )
    }

private fun levelEvidence(growth: CampaignGrowth?, gain: LevelGain, award: Boolean): Int? = when {
    !award -> growth?.evidence
    gain.fifth != null -> growth?.fifthWindow?.evidence
    gain.fourth != null -> growth?.fourthWindow?.evidence
    gain.third != null -> growth?.thirdWindow?.evidence
    else -> growth?.evidence
}

private fun timelineMemories(state: CampaignSessionV2): Map<String, ResidentMemory> {
    if (state.base.phase !in setOf(CampaignPhase.PLAY, CampaignPhase.HANDOFF)) return emptyMap()
    val places = state.journey?.away.orEmpty() + (state.here() to state.district())
    return places.flatMap { (place, site) ->
        site.people.memories.map { (resident, memory) -> residentId(place, resident) to memory }
    }.toMap()
}

private fun timelineEncounters(before: CampaignSessionV2, after: CampaignSessionV2, key: String?): List<Map<String, Any?>> {
    val old = timelineMemories(before)
    return timelineMemories(after).mapNotNull { (resident, memory) ->
        val prior = old[resident]
        if (prior == memory || key != null && key != resident) return@mapNotNull null
        mapOf(
            "resident" to resident,
            "outcomeBefore" to prior?.lastEncounter?.name,
            "outcomeAfter" to memory.lastEncounter.name,
            "healthBefore" to prior?.health,
            "healthAfter" to memory.health,
            "participants" to memory.fought.sorted(),
            "boss" to null,
            "death" to null,
        )
    }
}

private fun timelineJobs(before: CampaignSessionV2, after: CampaignSessionV2, key: String?): List<Map<String, Any?>> {
    val old = before.commissions?.results.orEmpty()
    val book = after.commissions ?: return emptyList()
    return book.results.mapNotNull { (work, receipt) ->
        val order = book.orders.single { it.key() == work }
        val resultKey = "result:" + order.operation
        if (old[work] == receipt || key != null && key !in setOf(work, resultKey)) return@mapNotNull null
        mapOf(
            "key" to resultKey,
            "order" to work,
            "status" to receipt.status.name,
            "orderRevision" to order.revision,
            "resultRevision" to receipt.revision,
            "dueWorldMinute" to order.due(),
            "workerContract" to order.task.hire,
            "recipient" to residentId(after.providers().getValue(order.task.hire).entry.place, order.task.recipient),
            "questCompleted" to null,
        )
    }
}
