package ai.aetherion.server

import ai.aetherion.ai.IntentResult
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
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.HeroSkills
import ai.aetherion.rules.SituationClock
import ai.aetherion.rules.TestResult
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.MapperFeature
import com.fasterxml.jackson.databind.json.JsonMapper

internal val trialJson = JsonMapper.builder().enable(com.fasterxml.jackson.core.StreamReadFeature.STRICT_DUPLICATE_DETECTION)
    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
    .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
    .enable(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES)
    .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
    .enable(DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS)
    .build()

/** Only the trusted adjudicator supplies outcomes. A proposed tick has no write path. */
internal class SituationTrial(private val storage: CampaignStoragePort, private val pin: CampaignCatalogPin) {
    fun create(id: CampaignId, draft: TableDraft, plans: List<ProcessRecord>, book: ContactBook? = null) {
        draft.checkExclusions()
        store(id, SceneArchive(TrialRecord(draft, plans, emptyList()), book), null)
    }

    fun fork(origin: CampaignId, target: CampaignId, expected: Long) = storage.transaction { tx ->
        val base = requireNotNull(tx.load(origin))
        decode(base)
        require(base.stateVersion == expected)
        tx.save(base.copy(campaignId = target))
    }

    fun read(id: CampaignId): SituationReadback = load(id).let { SituationReadback(it.record, it.linked) }

    fun relay(id: CampaignId, expected: Long, hop: MessageHop) {
        val base = load(id)
        requireNotNull(base.book)
        base.deliveries.firstOrNull { it.hop.turn == hop.turn }?.let {
            require(it.hop == hop)
            return
        }
        require(base.revision == expected)
        val delivery = Delivery(base.record.events.size, hop)
        store(id, base.copy(deliveries = base.deliveries + delivery), expected)
    }

    fun commit(id: CampaignId, seat: ActorId, expected: Long, outcome: ReviewedOutcome) {
        require(outcome.actor == seat.raw)
        val archive = load(id)
        val record = archive.record
        record.events.firstOrNull { it.turn == outcome.turn }?.let {
            require(it == outcome)
            return
        }
        require(archive.revision == expected)
        record.draft.checkExclusions()
        store(id, archive.copy(record = record.copy(events = record.events + outcome)), expected)
    }

    /** Server-only exploration. Decisions and checks are never supplied by the model. */
    fun resolveSearch(
        review: IntentResult,
        ruling: SearchRuling,
        confirmedBy: ActorId?,
        skills: HeroSkills,
        state: CombatState,
        engine: CombatEngine,
    ): TestResult? {
        if (confirmedBy == null) return null
        val source = ruling.speech
        require(confirmedBy == source.seat && skills.hero == confirmedBy)
        ruling.checkProposal(review)
        return storage.transaction { tx ->
            val archive = decode(requireNotNull(tx.load(source.campaign)))
            val view = SituationReadback(archive.record, archive.linked)
            require(view.version == source.version && !view.recorded(source.turn))
            require(view.draft.heroes.any { it.seat == confirmedBy.raw })
            fun branch(fact: FactKey): CampaignSave {
                val next = archive.record.copy(events = archive.record.events + ruling.outcome(fact))
                return validatedSave(source.campaign, archive.copy(record = next))
            }
            val found = branch(ruling.found)
            val missed = branch(ruling.missed)
            val test = ruling.roll(engine, skills, state)
            tx.save(if (test.success) found else missed, source.version)
            test
        }
    }

    private fun store(id: CampaignId, archive: SceneArchive, expected: Long?) {
        storage.save(validatedSave(id, archive), expected)
    }

    private fun validatedSave(id: CampaignId, archive: SceneArchive): CampaignSave {
        val save = archive.encode(id, pin)
        decode(save)
        return save
    }

    private fun load(id: CampaignId) = decode(requireNotNull(storage.load(id)))
    private fun decode(save: CampaignSave) = SceneArchive.decode(save, pin)
}

/** Server-only read model, reconstructed from the same accepted record after every reopen. */
internal class SituationReadback(private val record: TrialRecord, val linked: LinkedScene? = null) {
    val draft get() = record.draft
    val version get() = record.events.size.toLong() + (linked?.deliveries?.size ?: 0)
    fun recorded(turn: ai.aetherion.domain.TurnId): Boolean =
        record.events.any { it.turn == turn.raw } || linked?.deliveries?.any { it.hop.turn == turn.raw } == true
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

    fun journal(actor: ActorId): PersonalJournal {
        val hero = draft.heroes.singleOrNull { it.seat == actor.raw }
        require(hero != null || actor.raw in linked?.network?.actors.orEmpty())
        val own = record.events.filter { it.actor == actor.raw }
        val opening = draft.ideas.filter { hero != null && it.key in draft.opening }.map { it.wording }
        return PersonalJournal(
            version,
            hero,
            draft.premise.takeIf { hero != null },
            opening,
            known(actor).map { Observation(it.actor, it.fact) },
            linked?.heard(actor).orEmpty(),
            own.map { it.goal },
            commitments(actor),
        )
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
