package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort

/** Prepare external calls first. Only the returned transition may use live dice under the revision lock. */
internal class CampaignPlay(
    private val director: StoryPort,
    private val catalog: SqliteCatalogAdapter,
    private val dice: DicePort,
    private val engine: CampaignBattle,
    recall: EpisodeRecall?,
    private val audit: DraftAudit,
) {
    private val speech = CampaignSpeech(director, recall, engine, audit, GmReferences(catalog))
    private val fight = CampaignOrders(engine, director)
    private val partyOrders = PartyOrders(engine, director)

    fun prepare(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        if (state.base.phase != CampaignPhase.PLAY) {
            val next = state.enter(cmd, director, audit)
            return { next }
        }
        if (state.finale != null || cmd.verb == CampaignVerb.FINALE) {
            return { state.decideFinale(cmd, engine) }
        }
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
        val party = state.groupEncounter(engine)
        if (party != null && party.outcome == null) return partyOrders.prepare(state, party, cmd)
        return outsideParty(id, state, cmd)
    }

    private fun outsideParty(id: CampaignId, state: CampaignSessionV2, cmd: CampaignCommand): () -> CampaignSessionV2 {
        val base = state.base
        val encounter = state.encounter(engine)
        if (encounter != null && !encounter.ended) return fight.prepare(state, encounter, cmd)
        if (state.rest != null) return { finishRest(state, cmd) }
        if (cmd.verb == CampaignVerb.CANCEL) {
            cmd.fields()
            require(base.pending != null)
            return { state.cancelActivity(cmd) }
        }
        if (state.activity != null) return { confirm(state, cmd) }
        if (cmd.verb == CampaignVerb.SPEAK) {
            val next = speech.propose(id, state, cmd)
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
            CampaignVerb.SHEET -> state.addSheet(cmd, engine)
            CampaignVerb.ROLL -> {
                cmd.fields()
                require(base.plan != null)
                state.copy(base = base.roll(catalog, dice, state.actor(), state.sheet(engine.armorTable)))
            }
            else -> throw IllegalArgumentException()
        }
    }

    private fun confirm(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        require(cmd.verb == CampaignVerb.CONFIRM)
        val kind = requireNotNull(state.activity)
        if (kind == ActivityKind.WORK) return state.confirmWork(cmd)
        if (kind == ActivityKind.HIRE) return state.confirmHire(cmd)
        if (kind == ActivityKind.BUY) return state.confirmPurchase(cmd, engine.weapons)
        val line = requireNotNull(state.base.pending)
        if (kind == ActivityKind.DUEL) {
            if (cmd.input.has("opponents")) return PartyInvitation(state).open(cmd, engine)
            cmd.fields("speed")
            val speed = cmd.walkingSpeed()
            val key = requireNotNull(state.residents.pending)
            require(!state.residents.ambiguous(state.base.story.world, key))
            if (state.base.active in state.training || state.base.active in state.spells) return state.trainedDuel(engine, key, speed)
            val resident = state.residents.memories[key]?.health
            val result = engine.start(state.sheet(engine.armorTable), state.actor(), speed, resident, key)
            val target = state.residents.person(key, state.base.story.world)
            val next = state.record(line, "Началась схватка.", "Противник — " + target.take(120) + ".")
            return state.withEncounter(next, result)
        }
        cmd.fields()
        return rest(state, cmd, line, RestKind.valueOf(kind.name))
    }

    private fun rest(state: CampaignSessionV2, cmd: CampaignCommand, line: HeroLine, rest: RestKind): CampaignSessionV2 {
        val result = CampaignRest.begin(state.sheet(engine.armorTable), state.actor(), state.minute, rest)
        val window = if (rest == RestKind.SHORT) RestWindow(null, 0) else null
        val time = if (rest == RestKind.SHORT) "Прошёл час." else "Прошло восемь часов."
        val next = state.record(line, time, "Отдых завершён.")
        return state.copy(
            base = next,
            actors = state.actors + (cmd.seat to result.actor),
            activity = null,
            minute = result.minute,
            rest = window,
        )
    }

    private fun finishRest(state: CampaignSessionV2, cmd: CampaignCommand): CampaignSessionV2 {
        cmd.fields()
        if (cmd.verb == CampaignVerb.REST_FINISH) return state.copy(rest = null)
        require(cmd.verb == CampaignVerb.REST_SPEND && state.actor().availableHitDice.isNotEmpty())
        val result = CampaignRest.spend(state.sheet(engine.armorTable), state.actor(), state.minute, dice)
        return state.copy(actors = state.actors + (cmd.seat to result.actor), rest = RestWindow(result.face, result.healed))
    }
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
