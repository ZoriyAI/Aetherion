package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.StorageFailure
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

    /** Replay the accepted evidence up to a specific event. No StoryPort and no live DicePort. */
    fun restore(events: List<CampaignEvent>): CampaignSessionV2 {
        require(events.isNotEmpty())
        val root = trialJson.createObjectNode()
        var previous: CampaignSessionV2? = null
        for (event in events) {
            val current = replay(root, event, previous)
            require(matchesObjects(event, previous, current)) { "Object history does not match event" }
            previous = current
        }
        return requireNotNull(previous)
    }

    private fun matchesObjects(event: CampaignEvent, previous: CampaignSessionV2?, current: CampaignSessionV2): Boolean {
        val expected = CampaignObjects.changes(previous, current)
        if (event.objects == expected) return true
        if (event.objects == canonicalObjects(expected)) return true
        // Before Flyway V6 the sole scalar image was the decimal world minute. Match its exact value and identity.
        val legacy = expected.map { if (it.key == "clock:world") it.copy(state = current.minute.toString()) else it }
        return event.objects == legacy || event.objects == canonicalObjects(legacy)
    }

    private fun canonicalObjects(objects: List<ai.aetherion.domain.ObjectVersion>) = objects.map { objectVersion ->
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
