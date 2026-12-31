package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.reidentified
import ai.aetherion.rules.relocated

/** Bounded open field. The only resident profile admitted here is the pinned commoner baseline. */
internal class PartyBattle(
    private val engine: CampaignBattle,
    private val catalog: SqliteCatalogAdapter,
    private val profile: CampaignBattleProfile,
) {
    fun start(game: CampaignSessionV2, challenge: PartyChallenge): PartyResult {
        val hp = challenge.opponents.associateWith { game.residents.memories[it]?.health?.hp ?: profile.maximumHp }
        val rolls = mutableListOf<ThrownFace>()
        val recorded = challenge.atInitiative(game, engine)
        val actors = formation(game, recorded, hp, game.bardicDice, game.minute * 60)
        val frame = actors.start(engine.recording(rolls))
        return summary(PartyJournal(recorded, hp, rolls.toList(), emptyList(), game.bardicDice, game.minute * 60), actors, frame)
    }

    /** Keep each historical damage/declaration policy while restoring current rules for the next command. */
    fun resume(game: CampaignSessionV2, log: PartyJournal): PartyResult {
        val actors = formation(game, log.challenge, log.initialHp, log.initialBardic.orEmpty(), log.startSeconds ?: game.minute * 60)
        var frame = replayFaces(log.initiative, actors::start)
        val turn = mutableListOf(frame)
        var previous: PartyDecision? = null
        for ((index, step) in log.decisions.withIndex()) {
            require(step.owner == frame.next.raw)
            step.requireMindPredecessor(previous)
            requireHandsDecision(step.key, step.hands, step.influence, step.sneakOffer, step.rolls)
            val active = frame.beginDecision(step.sneakOffer == true, log.rulesFor(index))
            frame = replayFaces(step.rolls) { actors.play(active, step.key, it, step.influence, step.hands) }
                .replayedOffer(step.sneakOffer).copy(resolutionRules = BattleResolutionRules.CURRENT)
            previous = step
            if (turn.last().order != frame.order) turn.clear()
            turn.add(frame)
        }
        return summary(log, actors, frame).copy(turnFrames = turn.toList())
    }

    /** A new accepted command uses current rules and atomically appends any previously absent policy boundaries. */
    fun act(
        game: CampaignSessionV2,
        before: PartyResult,
        key: String,
        terms: InfluenceTerms? = null,
        hands: HandsChoice? = null,
    ): PartyResult {
        val log = before.journal
        val decision = PartyDecision(before.frame.next.raw, key, emptyList(), terms, hands = hands)
        decision.requireMindPredecessor(log.decisions.lastOrNull())
        requireHandsDecision(key, hands, terms, null, emptyList())
        if (key == "INFLUENCE_MIND" || hands != null || bardicInternal(key) || key in rebukeOrders) {
            require(before.frame == resume(game, log).frame)
        }
        val actors = formation(game, log.challenge, log.initialHp, log.initialBardic.orEmpty(), log.startSeconds ?: game.minute * 60)
        val faces = mutableListOf<ThrownFace>()
        val active = before.frame.beginDecision(offerSneak = true)
        val after = actors.play(active, key, engine.recording(faces), terms, hands).copy(offerSneak = false)
        val recorded = decision.copy(rolls = faces.toList(), sneakOffer = after.pendingSneak?.let { true })
        val turn = if (after.order == before.frame.order) before.turnFrames + after else listOf(after)
        return summary(log.append(recorded), actors, after).copy(turnFrames = turn)
    }

    private fun summary(log: PartyJournal, actors: PartyField, frame: CampaignBattleFrame): PartyResult {
        val heroes = log.challenge.heroes.associate {
            val id = it.initial.hero
            id to it.initial.afterCombatStep(frame)
        }
        val opponents = log.challenge.opponents.associateWith { key ->
            val unit = frame.state.fighters.getValue(ActorId(key.instance))
            CampaignResident(key.instance, unit.actor.hp.value, profile.maximumHp)
        }
        val legal = actors.legal(frame)
        return PartyResult(log, heroes, opponents, frame, legal, actors.outcome(frame), stepOptions = actors.stepOptions(frame, legal))
    }

    private fun formation(
        game: CampaignSessionV2,
        party: PartyChallenge,
        hp: Map<ResidentKey, Int>,
        bardic: Map<String, StoredBardicDie>,
        seconds: Long,
    ): PartyField {
        val sheets = party.sheets(game, engine)
        val speeds = party.heroes.associate { ActorId(it.initial.hero) to it.speed } +
            party.opponents.associate { ActorId(it.instance) to profile.npcSpeed }
        val anchor = party.heroes.first().initial.point.point()
        val offsets = listOf(0.0, 5.0, -5.0, 10.0)
        val fighters = linkedMapOf<ActorId, Combatant>()
        party.heroes.forEachIndexed { i, entry ->
            val id = ActorId(entry.initial.hero)
            val sheet = sheets.getValue(id)
            sheet.requireRecordedSpeed(entry.speed)
            game.requireSpeciesRecordedSpeed(sheet, entry.speed)
            val hero = entry.initial.toCombatant(sheet)
            fighters[id] = hero.relocated(anchor.copy(y = anchor.y + offsets[i]))
        }
        party.opponents.forEachIndexed { i, key ->
            val id = ActorId(key.instance)
            val npc = profile.unit(anchor.copy(y = anchor.y + offsets[i]), hp.getValue(key))
            fighters[id] = npc.reidentified(id)
        }
        val start = CombatState(fighters, metric = DistanceMetric.TACTICAL_GRID_5FT)
            .resumeRageTurns(party.heroes.map { it.initial })
        val features = game.base.sheets.keys.mapNotNull { seat ->
            game.sheet(engine.armorTable, seat).bardic?.let { ActorId(seat) to it }
        }.toMap()
        return PartyField(sheets, speeds, profile, start, bardic, seconds, features) {
            CombatEngine(catalog, ReviewedBlueprints { null }, it)
        }
    }
}

/** An enhancement is bound to its immediately preceding committed Influence, not a later surviving test. */
private fun PartyDecision.requireMindPredecessor(previous: PartyDecision?) {
    if (key != "INFLUENCE_MIND") return
    require(influence != null && previous?.key == "INFLUENCE")
    require(previous.owner == owner && previous.influence == influence)
    require(previous.rolls.any { it.sides == 20 })
}
