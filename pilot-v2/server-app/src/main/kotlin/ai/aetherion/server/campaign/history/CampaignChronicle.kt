package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Save and history share the dispatcher transaction. Neither a read nor a retry adds an event. */
internal object CampaignChronicle {
    fun verifySnapshot(storage: CampaignStoragePort, id: CampaignId, state: CampaignSessionV2) {
        if (storage.gameId(id) == null) return
        val revision = state.base.revision
        val head = storage.history(id, revision - 1, revision).singleOrNull()
            ?: throw StorageFailure.Integrity("Missing event for saved campaign")
        CampaignDelta.verifyHead(head.delta, state)
    }

    fun commit(
        tx: CampaignTransaction,
        save: CampaignSave,
        command: CampaignCommand,
        before: CampaignSessionV2?,
        after: CampaignSessionV2,
    ) {
        val id = save.campaignId
        if (before != null) ensureBase(tx, id, before)
        tx.save(save, before?.base?.revision)
        val event = CampaignEvent(
            after.base.revision,
            command.operation,
            command.seat,
            command.verb.name,
            command.input.toString(),
            CampaignDelta.encode(before, after),
            canonicalObjects(CampaignObjects.changes(before, after)),
        )
        tx.appendEvent(id, event)
    }

    private fun ensureBase(tx: CampaignTransaction, id: CampaignId, state: CampaignSessionV2) {
        val revision = state.base.revision
        val latest = tx.history(id, revision - 1, revision).singleOrNull()
        if (latest == null) {
            val imported = CampaignEvent(
                revision,
                "import-$revision",
                state.base.active,
                "IMPORT",
                "{}",
                CampaignDelta.encode(null, state),
                canonicalObjects(CampaignObjects.changes(null, state)),
            )
            tx.appendEvent(id, imported)
        } else {
            CampaignDelta.verifyHead(latest.delta, state)
        }
    }

    /** Only the active unresolved FREE/ASK thread, never raw commands or another seat's questions. */
    fun clarification(storage: CampaignStoragePort, id: CampaignId, state: CampaignSessionV2): ObjectNode? {
        if (!state.hasPendingSpeech()) return null
        val events = storage.history(id, 0L, state.base.revision)
        if (events.isEmpty()) {
            return if (state.base.answer?.kind == NarrationKind.ASK) {
                clarificationContext(requireNotNull(state.base.pending), listOf(askPair(state.base)))
            } else {
                null
            }
        }
        val root = trialJson.createObjectNode()
        var previous: CampaignSessionV2? = null
        val window = PendingSpeechWindow(state.base.active)
        for (event in events) {
            val next = replay(root, event, previous)
            require(matchesObjects(event, previous, next)) { "Object history does not match event" }
            previous = next
            window.observe(event, next)
        }
        return window.context().also {
            if (it == null && state.base.answer?.kind == NarrationKind.ASK) {
                throw StorageFailure.Integrity("Missing unresolved ASK event")
            }
        }
    }

    /** Replay the accepted evidence up to a specific event. No StoryPort and no live DicePort. */
    fun restore(events: List<CampaignEvent>): CampaignSessionV2 = replayVerified(events) { _, _, _ -> }

    /** Observer runs only after the same command, state-hash and object-chain checks as restore. */
    fun replayVerified(
        events: List<CampaignEvent>,
        observe: (CampaignEvent, CampaignSessionV2?, CampaignSessionV2) -> Unit,
    ): CampaignSessionV2 {
        require(events.isNotEmpty())
        val root = trialJson.createObjectNode()
        var previous: CampaignSessionV2? = null
        for (event in events) {
            val current = replay(root, event, previous)
            require(matchesObjects(event, previous, current)) { "Object history does not match event" }
            observe(event, previous, current)
            previous = current
        }
        return requireNotNull(previous)
    }

    private fun matchesObjects(event: CampaignEvent, previous: CampaignSessionV2?, current: CampaignSessionV2): Boolean {
        val expected = CampaignObjects.changes(previous, current)
        if (event.objects == expected) return true
        if (event.objects == canonicalObjects(expected)) return true
        // Intermediate builds wrote an explicit null for inactive Hero clocks. Only accept that exact variant.
        val nullableClocks = expected.map { it.withNullableHeroClock() }
        if (event.objects == nullableClocks || event.objects == canonicalObjects(nullableClocks)) return true
        // Every journey has explicit carry, including zero; its evidence cannot use a scalar clock.
        if (current.journey != null) return false
        // Before Flyway V6 the sole scalar image was the decimal world minute. Match its exact value and identity.
        val legacy = expected.map { if (it.key == "clock:world") it.copy(state = current.minute.toString()) else it }
        return event.objects == legacy || event.objects == canonicalObjects(legacy)
    }

    private fun canonicalObjects(objects: List<ObjectVersion>) = objects.map { objectVersion ->
        objectVersion.copy(state = objectVersion.state?.let(CampaignCanonicalJson::canonicalPayload))
    }

    private fun replay(tree: ObjectNode, event: CampaignEvent, before: CampaignSessionV2?): CampaignSessionV2 {
        val imported = event.verb == "IMPORT"
        require((before == null) == (imported || event.verb == "CREATE"))
        CampaignDelta.apply(tree, event.delta)
        val next = CampaignDelta.decodeHistory(tree)
        require(next.base.revision == event.revision)
        if (!imported) {
            val expected = before?.base?.revision ?: 0L
            val cmd =
                CampaignCommand(event.operation, expected, event.seat, CampaignVerb.valueOf(event.verb), trialJson.readTree(event.input))
            require(event.revision == expected + 1 && cmd.repeatOf(next.base))
        }
        return next
    }
}

private fun ObjectVersion.withNullableHeroClock(): ObjectVersion {
    val image = state ?: return this
    if (kind != "HERO") return this
    val data = trialJson.readTree(image)
    val actor = data.path("actor") as? ObjectNode ?: return this
    if (!actor.has("rageClock")) actor.putNull("rageClock")
    return copy(state = data.toString())
}

internal fun CampaignSessionV2.hasPendingSpeech(): Boolean = base.phase == CampaignPhase.PLAY &&
    base.pending?.kind == MoveKind.FREE &&
    base.plan == null &&
    activity == null

private fun askPair(base: CampaignSessionV1): Map<String, Any> =
    mapOf("hero" to requireNotNull(base.pending), "gm" to requireNotNull(base.answer))

private fun clarificationContext(original: HeroLine, recent: List<Map<String, Any>>): ObjectNode = trialJson.createObjectNode().also {
    it.set<JsonNode>("original", trialJson.valueToTree(original))
    it.set<JsonNode>("recent", trialJson.valueToTree(recent))
}

private class PendingSpeechWindow(private val seat: String) {
    private var original: HeroLine? = null
    private val recent = ArrayDeque<Map<String, Any>>()

    fun observe(event: CampaignEvent, state: CampaignSessionV2) {
        val base = state.base
        if (!state.samePendingSpeaker(seat)) {
            original = null
            recent.clear()
            return
        }
        if (!state.hasPendingSpeech() || base.answer?.kind != NarrationKind.ASK) return
        val line = event.clarificationLine(base)
        if (line?.kind != MoveKind.FREE || line.seat != seat) return
        if (original == null) original = line
        recent.addLast(mapOf("hero" to line, "gm" to requireNotNull(base.answer)))
        if (recent.size > 6) recent.removeFirst()
    }

    fun context(): ObjectNode? = original?.let { clarificationContext(it, recent.toList()) }
}

private fun CampaignSessionV2.samePendingSpeaker(seat: String): Boolean =
    base.active == seat && base.pending?.seat == seat && hasPendingSpeech()

private fun CampaignEvent.clarificationLine(base: CampaignSessionV1): HeroLine? = when (verb) {
    CampaignVerb.SPEAK.name -> trialJson.treeToValue(trialJson.readTree(input).required("line"), HeroLine::class.java)
    "IMPORT" -> base.pending
    else -> null
}
