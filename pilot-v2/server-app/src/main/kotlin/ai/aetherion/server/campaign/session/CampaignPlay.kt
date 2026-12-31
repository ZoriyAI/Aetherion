package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.ReviewedBlueprints

/** Prepare external calls first. Only the returned transition may use live dice under the revision lock. */
internal class CampaignPlay(
    private val director: StoryPort,
    private val catalog: SqliteCatalogAdapter,
    private val dice: DicePort,
    private val engine: CampaignBattle,
    recall: EpisodeRecall?,
    private val audit: DraftAudit,
    private val storage: CampaignStoragePort,
) {
    private val speech = CampaignSpeech(director, recall, engine, audit, GmReferences(catalog))
    private val fight = CampaignOrders(engine, director)
    private val partyOrders = PartyOrders(engine, director)

    fun prepare(id: CampaignId, current: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (cmd.verb == CampaignVerb.CONTINUE) {
            require(current.bardicOffer == null)
            return prepareMove(id, current, cmd)
        }
        val state = current.copy(
            rageReceipt = null,
            handsResult = null,
            windResult = null,
            mindResult = null,
            bardicResult = null,
            bardicGrant = null,
            parleyMindRevision = null,
        )
        return when {
            state.bardicOffer != null -> { -> state.decideBardic(cmd, dice, engine) }
            state.parleyMind != null -> { -> state.decideParleyMind(engine, cmd) }
            state.tacticalMind != null -> { -> state.decideMind(cmd, state.sheet(engine.armorTable), dice) }
            else -> prepareMove(id, state, cmd)
        }
    }

    private fun prepareMove(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (state.base.phase != CampaignPhase.PLAY) {
            val next = state.enter(cmd, director, audit)
            return { next }
        }
        if (state.finale != null || cmd.verb == CampaignVerb.FINALE) {
            return { state.decideFinale(cmd, engine) }
        }
        if (cmd.verb == CampaignVerb.WAIT_FOR_RECOVERY) return { state.requestRecovery(cmd, engine) }
        if (cmd.verb == CampaignVerb.GROWTH) return state.prepareGrowth(cmd, engine, director, dice)
        if (state.journey?.awaitingDecision() == true) {
            val next = state.decideJourney(cmd)
            val arrived = PlaceReturn(director, audit).observe(state, next, cmd)
            return { arrived }
        }
        if (cmd.verb == CampaignVerb.CONTINUE) {
            cmd.fields()
            return { state }
        }
        return play(id, state, cmd)
    }

    private fun play(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (state.parleys?.pending != null) return ParleyDirector(engine, director).prepare(state, cmd)
        if (state.pack?.offer != null || cmd.verb == CampaignVerb.GEAR) return { state.changeGear(cmd, engine) }
        if (state.rally != null) return { state.answerInvitation(cmd, engine) }
        if (cmd.verb == CampaignVerb.LAY_ON_HANDS) return { state.placeHands(cmd, engine, catalog) }
        if (cmd.verb == CampaignVerb.FONT_OF_INSPIRATION) return { state.recoverFont(cmd, engine) }
        val party = state.groupEncounter(engine)
        if (party != null && party.outcome == null) return partyOrders.prepare(state, party, cmd)
        return outsideParty(id, state, cmd)
    }

    private fun outsideParty(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        val base = state.base
        val encounter = state.encounter(engine)
        if (encounter != null && !encounter.ended) return fight.prepare(state, encounter, cmd)
        if (state.rest != null) return { state.finishRest(cmd, engine, dice) }
        if (cmd.verb == CampaignVerb.CANCEL) {
            cmd.fields()
            require(base.pending != null)
            return { state.cancelActivity(cmd) }
        }
        if (state.activity != null) return { confirm(state, cmd, engine) }
        if (cmd.verb == CampaignVerb.SPEAK) {
            state.declareSceneRage(cmd, engine)?.let { return it }
            val next = speech.resume(id, state, cmd, storage)
            return { next }
        }
        return { ordinary(state, cmd) }
    }

    private fun ordinary(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        val base = state.base
        return when (cmd.verb) {
            CampaignVerb.PASS -> {
                cmd.fields("next")
                val next = cmd.text("next")
                require(next != base.active && base.pending == null)
                state.copy(base = base.copy(phase = CampaignPhase.HANDOFF, active = next, answer = null, lastRoll = null))
            }
            CampaignVerb.RAGE, CampaignVerb.EXTEND_RAGE -> state.startSceneRage(cmd, engine)
            CampaignVerb.BARDIC_INSPIRATION -> state.grantBardic(cmd, engine)
            CampaignVerb.SHEET -> state.addSheet(cmd, engine)
            CampaignVerb.SECOND_WIND -> state.restoringBreath(cmd, engine, CombatEngine(catalog, ReviewedBlueprints { null }, dice))
            CampaignVerb.ROLL -> {
                cmd.fields()
                require(base.plan != null)
                state.attemptCheck(state.sheet(engine.armorTable), catalog, dice)
            }
            else -> throw IllegalArgumentException()
        }
    }
}

/** Confirms a new activity; [DuelRulesRoute] selects battle admission without changing any existing journal's replay owner. */
private fun confirm(state: CampaignSessionV2, cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.CONFIRM)
    val kind = requireNotNull(state.activity)
    if (kind == ActivityKind.WORK) return state.confirmWork(cmd)
    if (kind == ActivityKind.HIRE) return state.confirmHire(cmd)
    if (kind == ActivityKind.BUY) return state.confirmPurchase(cmd, engine.weapons)
    val line = requireNotNull(state.base.pending)
    if (kind == ActivityKind.DUEL) {
        if (cmd.input.has("opponents")) return PartyInvitation(state).open(cmd, engine)
        cmd.fields("speed")
        val speed = cmd.walkingSpeed(state)
        val key = requireNotNull(state.residents.pending)
        require(!state.residents.ambiguous(state.base.story.world, key))
        if (DuelRulesRoute.select(state) == DuelRulesRoute.SHARED_FIELD) return state.trainedDuel(engine, key, speed)
        val resident = state.residents.memories[key]?.health
        val result = engine.start(state.sheet(engine.armorTable), state.actor(), speed, resident, key)
        val target = state.residents.person(key, state.base.story.world)
        val next = state.record(line, "Началась схватка.", "Противник — " + target.take(120) + ".")
        return state.withEncounter(next, result)
    }
    cmd.fields()
    return state.rest(cmd, line, RestKind.valueOf(kind.name), engine)
}

private fun CampaignSessionV2.enter(cmd: CampaignCommand, director: StoryPort, audit: DraftAudit): CampaignSessionV2 {
    if (base.phase != CampaignPhase.HANDOFF) return revise(this, cmd, director, audit)
    require(cmd.verb == CampaignVerb.REVEAL)
    cmd.fields()
    return copy(base = base.copy(phase = CampaignPhase.PLAY))
}

private fun CampaignSessionV2.cancelActivity(cmd: CampaignCommand) = copy(
    base = base.copy(answer = null, pending = null, plan = null),
    activity = null,
    residents = residents.copy(pending = null),
    market = market?.copy(quote = null),
    services = if (activity == ActivityKind.HIRE) services?.cancel(base, cmd) else services,
    commissions = commissions?.clearOffer(),
)

private fun CampaignSpeech.resume(
    id: CampaignId,
    state: CampaignSessionV2,
    cmd: CampaignCommand,
    storage: CampaignStoragePort,
): CampaignSessionV2 {
    val clarification = CampaignChronicle.clarification(storage, id, state)
    val next = propose(id, state, cmd, clarification)
    val original = clarification?.get("original")?.let { trialJson.treeToValue(it, HeroLine::class.java) } ?: return next
    val asked = next.base.answer?.kind == NarrationKind.ASK && next.base.pending != null && next.base.plan == null
    return if (asked && next.activity == null) next.copy(base = next.base.copy(pending = original)) else next
}
