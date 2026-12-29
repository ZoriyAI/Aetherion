package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.TurnOrder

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

    fun resume(game: CampaignSessionV2, log: PartyJournal): PartyResult {
        val actors = formation(game, log.challenge, log.initialHp, log.initialBardic.orEmpty(), log.startSeconds ?: game.minute * 60)
        var frame = replayFaces(log.initiative, actors::start)
        val turn = mutableListOf(frame)
        var previous: PartyDecision? = null
        for (step in log.decisions) {
            require(step.owner == frame.next.raw)
            step.requireMindPredecessor(previous)
            requireHandsDecision(step.key, step.hands, step.influence, step.sneakOffer, step.rolls)
            val active = frame.copy(offerSneak = step.sneakOffer == true, rebukeResult = null)
            frame = replayFaces(step.rolls) { actors.play(active, step.key, it, step.influence, step.hands) }.replayedOffer(step.sneakOffer)
            previous = step
            if (turn.last().order != frame.order) turn.clear()
            turn.add(frame)
        }
        return summary(log, actors, frame).copy(turnFrames = turn.toList())
    }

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
        val active = before.frame.copy(offerSneak = true, rebukeResult = null)
        val after = actors.play(active, key, engine.recording(faces), terms, hands).copy(offerSneak = false)
        val recorded = decision.copy(rolls = faces.toList(), sneakOffer = after.pendingSneak?.let { true })
        val turn = if (after.order == before.frame.order) before.turnFrames + after else listOf(after)
        return summary(log.copy(decisions = log.decisions + recorded), actors, after).copy(turnFrames = turn)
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
        return PartyResult(log, heroes, opponents, frame, actors.legal(frame), actors.outcome(frame))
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
            fighters[id] = hero.copy(point = anchor.copy(y = anchor.y + offsets[i]))
        }
        party.opponents.forEachIndexed { i, key ->
            val id = ActorId(key.instance)
            val npc = profile.unit(anchor.copy(y = anchor.y + offsets[i]), hp.getValue(key))
            fighters[id] = npc.copy(actor = ActorState(id, npc.actor.hp, npc.actor.maxHp))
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

private class PartyField(
    private val sheets: Map<ActorId, CharacterSheet>,
    private val speeds: Map<ActorId, Int>,
    private val profile: CampaignBattleProfile,
    private val initial: CombatState,
    private val bardic: Map<String, StoredBardicDie>,
    private val seconds: Long,
    private val bardicFeatures: Map<ActorId, ai.aetherion.rules.BardicInspiration>,
    private val engine: (DicePort) -> CombatEngine,
) {
    private val lines = initial.fighters.keys.flatMap { a -> initial.fighters.keys.filter { it != a }.map { b -> a to b } }
        .associateWith { profile.path }
    private val turns = PartyTurns(sheets, speeds, profile)
    private val preview = engine(DicePort { error("Preview must not roll") })
    private val actions = PartyBattleActions(sheets, speeds, profile, preview)
    private val motion = PartyBattleMovement(sheets, profile, preview)

    fun start(source: DicePort): CampaignBattleFrame {
        val entries = initial.fighters.keys.map { id ->
            val sheet = sheets[id]
            if (sheet != null) {
                InitiativeEntry(id, profile.dexterity(sheet, id))
            } else {
                InitiativeEntry(id, profile.dexterity(sheets.values.first(), profile.npc), group = "commoner")
            }
        }
        val armored = sheets.values.fold(initial, CampaignBattleArmor::apply)
        val order = TurnOrder.roll(entries, armored, source)
        val ready = order.startTurn(initial.copy(lines = lines), turns.speed(order.current), source)
        return CampaignBattleFrame(ready, order, bardicDice = bardic, bardicStartSeconds = seconds)
    }

    fun outcome(frame: CampaignBattleFrame) = turns.outcome(frame)

    fun legal(frame: CampaignBattleFrame): List<String> = when {
        outcome(frame) != null -> emptyList()
        frame.rebuke != null -> rebukeOrders
        frame.pendingBardic != null -> frame.bardicOrders(sheets)
        frame.pendingSneak != null -> sneakOrders
        frame.state.window != null -> partyReactionLegal(frame, sheets, profile, motion)
        frame.state.awaitingConcentration != null -> listOf("CONCENTRATION_SAVE")
        frame.deathSaveDue -> listOf("DEATH_SAVE")
        else -> actions.legal(frame) + motion.legal(frame) + turns.allowed(frame) + frame.bardicOrders(sheets)
    }

    fun play(frame: CampaignBattleFrame, key: String, dice: DicePort, terms: InfluenceTerms?, hands: HandsChoice?): CampaignBattleFrame {
        val combat = engine(dice)
        require(outcome(frame) == null)
        frame.requireDamageResponse(key, terms, hands)
        if (bardicInternal(key)) return playBardic(frame, key, dice, combat, terms, hands, legal(frame), sheets, bardicFeatures, profile)
        if (hands != null) {
            require(key == BattleOrder.LAY_ON_HANDS.name && terms == null)
            return frame.layOnHands(requireNotNull(sheets[frame.next]), combat, ActorId(hands.target), hands)
        }
        if (terms != null) {
            require(frame.pendingSneak == null)
            if (key == "INFLUENCE_MIND") {
                return frame.influenceMind(sheets.getValue(frame.next), terms, ActorId(terms.recipient.instance), dice)
            }
            require(key == "INFLUENCE")
            val ready = frame.beforeStrikeDecision(key)
            return ready.influence(combat, profile, sheets.getValue(frame.next), terms, ActorId(terms.recipient.instance))
        }
        if (key == "RATIFY" || key == "VETO") {
            require(frame.readyForPeace(sheets.keys))
            return frame.copy(truce = key == "RATIFY", willing = emptySet())
        }
        return ordinary(frame.beforeStrikeDecision(key), key, dice, combat)
    }

    private fun ordinary(frame: CampaignBattleFrame, key: String, dice: DicePort, combat: CombatEngine): CampaignBattleFrame {
        require(key in legal(frame))
        val movement = PartyBattleMovement(sheets, profile, combat)
        val clean = frame.afterOrder(key).copy(hit = null, damage = null, healed = null, spellSave = null)
        val after = when (val verb = key.substringBefore(':')) {
            "APPROACH", "RETREAT" -> movement.move(clean, BattleOrder.valueOf(verb), ActorId(key.substringAfter(':')))
            in reactionOrders -> reactionAnswer(clean, key, movement, combat)
            in sneakOrders -> finishSneak(clean, combat, movement, verb)
            "CONCENTRATION_SAVE" -> movement.concentration(clean)
            "END_TURN" -> turns.advance(clean, dice)
            "DEATH_SAVE" -> turns.deathSave(clean, combat)
            "TRUCE" -> clean.copy(truce = true)
            else -> PartyBattleActions(sheets, speeds, profile, combat).apply(clean, key)
        }
        // Relocation invalidates cached sight lines. All paths on this open field remain clear.
        val open = after.state.copy(lines = lines)
        val resolved = after.copy(state = open, passage = after.passage?.withState(open))
        return turns.afterInterrupt(resolved, dice)
    }

    private fun finishSneak(
        frame: CampaignBattleFrame,
        combat: CombatEngine,
        movement: PartyBattleMovement,
        key: String,
    ): CampaignBattleFrame {
        val use = key == BattleOrder.SNEAK_ATTACK.name
        if (requireNotNull(frame.pendingSneak).opportunity) return movement.finishSneak(frame, use)
        return frame.finishStrike(sheets.getValue(frame.next), combat, use)
    }

    private fun reactionAnswer(
        frame: CampaignBattleFrame,
        key: String,
        movement: PartyBattleMovement,
        combat: CombatEngine,
    ): CampaignBattleFrame {
        if (key in rebukeOrders) return frame.answerRebuke(sheets.getValue(frame.next), key, profile.casting, combat)
        if (key in martialReactionKeys) return movement.answer(frame, BattleOrder.valueOf(key))
        if (key in setOf("ACCEPT", "DECLINE", "ACCEPT_WEAPON", "ACCEPT_WEAPON_2H")) {
            return movement.answer(frame, BattleOrder.valueOf(key))
        }
        val order = if (key.endsWith("_2H")) BattleOrder.ACCEPT_WEAPON_2H else BattleOrder.ACCEPT_WEAPON
        return movement.answer(frame, order, requireNotNull(profile.trainedMastery(sheets.getValue(frame.next))))
    }
}

/** An enhancement is bound to its immediately preceding committed Influence, not a later surviving test. */
private fun PartyDecision.requireMindPredecessor(previous: PartyDecision?) {
    if (key != "INFLUENCE_MIND") return
    require(influence != null && previous?.key == "INFLUENCE")
    require(previous.owner == owner && previous.influence == influence)
    require(previous.rolls.any { it.sides == 20 })
}

private val reactionOrders = setOf(
    "ACCEPT", "ACCEPT_WEAPON", "ACCEPT_WEAPON_2H", "DECLINE",
    "ACCEPT_SAP", "ACCEPT_VEX", "ACCEPT_SLOW", "ACCEPT_TOPPLE", "ACCEPT_SAP_2H", "ACCEPT_TOPPLE_2H",
) + martialReactionKeys + rebukeOrders
