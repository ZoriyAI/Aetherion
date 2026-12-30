package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent

/** Local operator projection. Its input is the complete stored history, never a phone payload. */
internal fun campaignTimeline(events: List<CampaignEvent>, through: Long, objectKey: String? = null): Map<String, Any?> {
    require(objectKey == null || objectKey.isNotBlank()) { "Object key must be nonblank" }
    require(events.any { it.revision == through }) { "Requested revision is not a stored event" }
    val reader = CampaignTimelineReader(through, objectKey)
    val head = CampaignChronicle.replayVerified(events, reader::observe)
    return mapOf(
        "schema" to "campaign-timeline/v1",
        "scope" to "LOCAL_OPERATOR",
        "through" to through,
        "verifiedThrough" to head.base.revision,
        "objectKey" to objectKey,
        "frames" to reader.frames.toList(),
        "limitations" to mapOf("bossTyping" to "UNKNOWN", "questCompletionTyping" to "UNKNOWN"),
    )
}

private class CampaignTimelineReader(private val through: Long, private val objectKey: String?) {
    val frames = mutableListOf<Map<String, Any?>>()
    private val objects = CampaignTimelineObjects()

    fun observe(event: CampaignEvent, before: CampaignSessionV2?, after: CampaignSessionV2) {
        val changes = objects.observe(event)
        if (event.revision > through) return
        val selected = changes.filter { objectKey == null || it["key"] == objectKey }
        if (objectKey != null && selected.isEmpty()) return
        frames.add(
            mapOf(
                "revision" to event.revision,
                "previousRevision" to before?.base?.revision,
                "operation" to event.operation,
                "seat" to event.seat,
                "verb" to event.verb,
                "worldMinute" to after.minute,
                "importBaseline" to (event.verb == "IMPORT"),
                "applied" to if (objectKey == null && event.verb !in setOf("IMPORT", "REVEAL")) after.appearanceRecord() else null,
                "publicEvents" to if (objectKey == null) timelinePublicEvents(event, before, after) else emptyList(),
                "objects" to selected,
                "evidence" to timelineEvidence(event, before, after, objectKey),
            ),
        )
    }
}

private fun CampaignSessionV2.appearanceRecord(): Map<String, String>? {
    val id = actionTerm ?: return null
    val terms = requireNotNull(base.story.group.worldTerms)
    return mapOf("key" to id, "name" to terms.names.getValue(id), "description" to requireNotNull(terms.appearances).getValue(id))
}

private fun timelinePublicEvents(event: CampaignEvent, before: CampaignSessionV2?, after: CampaignSessionV2): List<Map<String, Any?>> {
    if (event.verb == "IMPORT" || before == null) return emptyList()
    val old = before.base.story.history
    val fresh = after.base.story.history
    val prefix = old.zip(fresh).takeWhile { (a, b) -> a == b }.size
    val hidden = after.privateStoryPositions()
    return (prefix until fresh.size).filter { it !in hidden }.map { index ->
        val exchange = fresh[index]
        mapOf(
            "position" to index + 1,
            "reply" to exchange.gm.reply,
            "development" to exchange.gm.development,
            "threadDecision" to exchange.hero.thread?.let {
                mapOf("seat" to exchange.hero.seat, "thread" to it.name, "decision" to exchange.hero.kind.name)
            },
        )
    }
}
