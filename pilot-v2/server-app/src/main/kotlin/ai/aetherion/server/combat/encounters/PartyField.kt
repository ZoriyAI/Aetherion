package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.TurnOrder

/**
 * Routes one party order using the same sheets for legal previews and actual combat.
 * Preview dice always fail. Only execution may roll, and [PartyTurns] resumes the interrupted turn.
 */
internal class PartyField(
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

    fun legal(frame: CampaignBattleFrame): List<String> = if (outcome(frame) != null) {
        emptyList()
    } else {
        frame.pendingPartyOrders(sheets, profile, motion)
            ?: (actions.legal(frame) + motion.legal(frame) + turns.allowed(frame) + frame.bardicOrders(sheets))
    }

    /** Retains the exact passage options for projection only while a legal human grid step is offered. */
    fun stepOptions(frame: CampaignBattleFrame, legal: List<String>) =
        if (legal.any { it in partyGridKeys }) motion.options(frame) else emptyList()

    fun play(frame: CampaignBattleFrame, key: String, dice: DicePort, terms: InfluenceTerms?, hands: HandsChoice?): CampaignBattleFrame {
        val combat = engine(dice)
        require(outcome(frame) == null)
        if (key == "END_ELDRITCH_BLAST") return frame.finishSpellBeams(terms, hands, legal(frame))
        frame.requireDamageResponse(key, terms, hands)
        if (bardicInternal(key)) return playBardic(frame, key, dice, combat, terms, hands, legal(frame), sheets, bardicFeatures, profile)
        if (key.isFontOrder()) return fontDecision(frame, key, terms, hands)
        if (hands != null) {
            require(key == BattleOrder.LAY_ON_HANDS.name && terms == null)
            return frame.layOnHands(requireNotNull(sheets[frame.next]), combat, ActorId(hands.target), hands)
        }
        if (terms != null) return influenceDecision(frame, key, terms, combat, dice)
        if (key == "RATIFY" || key == "VETO") {
            require(frame.readyForPeace(sheets.keys))
            return frame.copy(truce = key == "RATIFY", willing = emptySet())
        }
        return ordinary(frame.beforeStrikeDecision(key), key, dice, combat)
    }

    /** A Font exchange cannot carry another choice or erase the preceding frame's non-resource bookkeeping. */
    private fun fontDecision(frame: CampaignBattleFrame, key: String, terms: InfluenceTerms?, hands: HandsChoice?): CampaignBattleFrame {
        require(terms == null && hands == null && key in legal(frame))
        return actions.apply(frame, key)
    }

    private fun influenceDecision(
        frame: CampaignBattleFrame,
        key: String,
        terms: InfluenceTerms,
        combat: CombatEngine,
        dice: DicePort,
    ): CampaignBattleFrame {
        require(frame.pendingSneak == null)
        if (key == "INFLUENCE_MIND") {
            return frame.influenceMind(sheets.getValue(frame.next), terms, ActorId(terms.recipient.instance), dice)
        }
        require(key == "INFLUENCE")
        return frame.beforeStrikeDecision(
            key,
        ).influence(combat, profile, sheets.getValue(frame.next), terms, ActorId(terms.recipient.instance))
    }

    private fun ordinary(frame: CampaignBattleFrame, key: String, dice: DicePort, combat: CombatEngine): CampaignBattleFrame {
        require(key in legal(frame))
        val movement = PartyBattleMovement(sheets, profile, combat)
        val clean = frame.afterOrder(key).copy(hit = null, damage = null, healed = null, spellSave = null)
        val after = executeOrdinary(clean, key, dice, combat, movement)
        // Relocation invalidates cached sight lines. All paths on this open field remain clear.
        val open = after.state.copy(lines = lines)
        val resolved = after.copy(state = open, passage = after.passage?.withState(open))
        return turns.afterInterrupt(resolved, dice)
    }

    private fun executeOrdinary(
        clean: CampaignBattleFrame,
        key: String,
        dice: DicePort,
        combat: CombatEngine,
        movement: PartyBattleMovement,
    ): CampaignBattleFrame = when (val verb = key.substringBefore(':')) {
        in partyGridKeys, "APPROACH", "RETREAT" -> movement.executeMove(clean, key)
        in reactionOrders -> reactionAnswer(clean, key, movement, combat)
        in sneakOrders -> clean.resolvePartySneak(sheets, combat, movement, verb)
        "CONCENTRATION_SAVE" -> movement.concentration(clean)
        "END_TURN" -> turns.advance(clean, dice)
        "DEATH_SAVE" -> turns.deathSave(clean, combat)
        "TRUCE" -> clean.copy(truce = true)
        else -> PartyBattleActions(sheets, speeds, profile, combat).apply(clean, key)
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

/** Resume the original strike or the interrupted movement without rolling a second attack. */
private fun CampaignBattleFrame.resolvePartySneak(
    sheets: Map<ActorId, CharacterSheet>,
    combat: CombatEngine,
    movement: PartyBattleMovement,
    key: String,
): CampaignBattleFrame {
    val use = key == BattleOrder.SNEAK_ATTACK.name
    if (requireNotNull(pendingSneak).opportunity) return movement.finishSneak(this, use)
    return finishStrike(sheets.getValue(next), combat, use)
}

private val reactionOrders = setOf(
    "ACCEPT", "ACCEPT_WEAPON", "ACCEPT_WEAPON_2H", "DECLINE",
    "ACCEPT_SAP", "ACCEPT_VEX", "ACCEPT_SLOW", "ACCEPT_TOPPLE", "ACCEPT_SAP_2H", "ACCEPT_TOPPLE_2H",
) + martialReactionKeys + rebukeOrders

/** Pending choices precede all ordinary actions; concentration and reactions can suspend the remaining spell beams. */
private fun CampaignBattleFrame.pendingPartyOrders(
    sheets: Map<ActorId, CharacterSheet>,
    profile: CampaignBattleProfile,
    motion: PartyBattleMovement,
): List<String>? = when {
    rebuke != null -> rebukeOrders
    pendingBardic != null -> bardicOrders(sheets)
    pendingSneak != null -> sneakOrders
    state.window != null -> partyReactionLegal(this, sheets, profile, motion)
    state.awaitingConcentration != null -> listOf("CONCENTRATION_SAVE")
    pendingBeams != null -> profile.casting.beamOrders(sheets.getValue(order.current), this, state.fighters.keys - sheets.keys)
    deathSaveDue -> listOf("DEATH_SAVE")
    else -> null
}

/** An explicit decline discards only unrolled beams and never ends the turn or pays another action. */
private fun CampaignBattleFrame.finishSpellBeams(terms: InfluenceTerms?, hands: HandsChoice?, legal: List<String>): CampaignBattleFrame {
    require("END_ELDRITCH_BLAST" in legal && terms == null && hands == null)
    return copy(pendingBeams = null)
}
