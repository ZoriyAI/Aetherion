package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessId
import ai.aetherion.observer.ProcessProjection
import ai.aetherion.observer.ProcessView
import ai.aetherion.rules.SituationClock
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.MapperFeature
import com.fasterxml.jackson.databind.json.JsonMapper

internal val trialJson = JsonMapper.builder().enable(com.fasterxml.jackson.core.StreamReadFeature.STRICT_DUPLICATE_DETECTION)
    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
    .enable(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
    .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
    .enable(DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS)
    .build()

/** Only the trusted adjudicator supplies outcomes. A proposed tick has no write path. */
internal class SituationTrial(private val storage: CampaignStoragePort, private val pin: CampaignCatalogPin) {
    private val engine = "situation-trial-1"

    fun create(id: CampaignId, draft: TableDraft, plans: List<ProcessRecord>) {
        draft.checkExclusions()
        store(id, TrialRecord(draft, plans, emptyList()), null)
    }

    fun fork(origin: CampaignId, target: CampaignId, expected: Long) = storage.transaction { tx ->
        val base = checked(requireNotNull(tx.load(origin)))
        require(base.stateVersion == expected)
        tx.save(base.copy(campaignId = target))
    }

    fun read(id: CampaignId): SituationReadback = SituationReadback(decode(checked(requireNotNull(storage.load(id)))))

    fun commit(id: CampaignId, seat: ActorId, expected: Long, outcome: ReviewedOutcome) {
        require(outcome.actor == seat.raw)
        val save = checked(requireNotNull(storage.load(id)))
        val record = decode(save)
        record.events.firstOrNull { it.turn == outcome.turn }?.let {
            require(it == outcome)
            return
        }
        require(save.stateVersion == expected)
        record.draft.checkExclusions()
        store(id, record.copy(events = record.events + outcome), expected)
    }

    private fun store(id: CampaignId, record: TrialRecord, expected: Long?) {
        val payload = trialJson.writeValueAsString(record)
        val save = CampaignSave(id, 1, engine, pin, record.events.size.toLong(), payload)
        checked(save)
        storage.save(save, expected)
    }

    private fun checked(save: CampaignSave): CampaignSave {
        require(save.engineVersion == engine && save.saveSchemaVersion == 1 && save.pin == pin)
        val record = decode(save)
        require(record.events.size.toLong() == save.stateVersion)
        SituationReadback(record)
        return save
    }

    private fun decode(save: CampaignSave) = trialJson.readValue(save.payload, TrialRecord::class.java)
}

/** Server-only read model, reconstructed from the same accepted record after every reopen. */
internal class SituationReadback(private val record: TrialRecord) {
    val draft get() = record.draft
    val version get() = record.events.size.toLong()
    fun recorded(turn: ai.aetherion.domain.TurnId): Boolean = record.events.any { it.turn == turn.raw }
    private val clocks = record.processes.map { SituationClock(it.plan()) }.map { clock ->
        record.events.fold(clock) { state, entry ->
            val event = entry.evidence()
            state.consider(event.turn, mapOf(event.turn to event))
        }
    }

    init {
        require(record.events.map { it.turn }.distinct().size == record.events.size)
        require(clocks.map { it.plan.id }.distinct().size == clocks.size)
        clocks.forEach { clock ->
            require(clock.plan.consequence.raw !in draft.rejected)
            require(clock.plan.milestones.none { it.fact.raw in draft.rejected })
        }
        record.events.forEach { event ->
            event.evidence()
            require(draft.heroes.any { it.seat == event.actor })
            require(event.fact !in draft.rejected)
        }
    }

    fun factTrail() = record.events.map { it.evidence() }
    fun effects() = clocks.flatMap { it.facts }
    fun commitments(actor: ActorId) = record.events.filter { it.actor == actor.raw }.mapNotNull { it.promise }

    private fun known(actor: ActorId) = record.events.filter { actor.raw in it.witnesses || it.actor == actor.raw }
    fun witnessedBy(actor: ActorId) = known(actor).map { FactKey(it.fact) }

    fun recall(actor: ActorId, limit: Int = 10): Recall {
        require(limit in 1..100)
        val visible = known(actor).takeLast(limit).map { KnownEvent(ai.aetherion.domain.TurnId(it.turn), FactKey(it.fact)) }
        return Recall(visible, commitments(actor))
    }

    fun view(key: ProcessId, actor: ActorId?): ProcessView? {
        if (actor != null && draft.heroes.none { it.seat == actor.raw }) return null
        val clock = clocks.singleOrNull { it.plan.id == key } ?: return null
        val access = if (actor != null && discovered(clock, actor)) mapOf(actor to Disclosure.VISIBLE) else emptyMap()
        return ProcessProjection(clock.plan.visibility, access).project(clock.reading, actor)
    }

    private fun discovered(clock: SituationClock, actor: ActorId): Boolean {
        val clue = clock.plan.clue ?: return false
        return record.events.any { outcome ->
            val event = outcome.evidence()
            event.fact == clue &&
                event.scope == clock.plan.scope &&
                event.source == clock.plan.source &&
                (actor.raw in outcome.witnesses || actor.raw == outcome.actor)
        }
    }
}
