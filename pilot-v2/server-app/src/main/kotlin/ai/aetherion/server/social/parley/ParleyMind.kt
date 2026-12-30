package ai.aetherion.server

import ai.aetherion.domain.RollKind
import ai.aetherion.rules.Reception
import ai.aetherion.rules.TestResult

/** Both possible replies stay private until the speaker decides. The journal owns the dice and terms. */
@JvmRecord
internal data class ParleyMind(val offer: ParleyOffer, val lines: ParleyLines, val openedAt: Long)

internal fun CampaignSessionV2.influenceResident(
    engine: CampaignBattle,
    cmd: CampaignCommand,
    dialogue: ParleyMind,
    terms: InfluenceTerms,
): CampaignSessionV2 {
    val next = applyInfluence(engine, terms, BattleOrder.INFLUENCE)
    val check = next.parleyCheck(engine)
    val sheet = next.sheet(engine.armorTable)
    if (check?.allowsMind() == true && sheet.wind?.canThink(next.actor().toCombatant(sheet)) == true) {
        return next.copy(parleyMind = dialogue)
    }
    return next.concludeInfluence(engine, cmd, dialogue, terms, check)
}

private fun TestResult.allowsMind() =
    kind == RollKind.ABILITY_CHECK && !success && !automaticFailure && natural != null && total != null && targetNumber != null

private fun CampaignSessionV2.applyInfluence(engine: CampaignBattle, terms: InfluenceTerms, order: BattleOrder): CampaignSessionV2 {
    val group = groupEncounter(engine)
    if (group != null) return withParty(engine.group.act(this, group, order.name, terms))
    val duel = engine.act(sheet(engine.armorTable), requireNotNull(battle), order, terms)
    return withEncounter(base, duel)
}

internal fun CampaignSessionV2.decideParleyMind(engine: CampaignBattle, cmd: CampaignCommand): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.TACTICAL_MIND && cmd.seat == base.active)
    cmd.fields("use")
    val use = cmd.input.path("use")
    require(use.isBoolean)
    val dialogue = requireNotNull(parleyMind)
    val terms = influenceStep().terms
    val ready = copy(parleyMind = null)
    val next = if (use.booleanValue()) ready.applyInfluence(engine, terms, BattleOrder.INFLUENCE_MIND) else ready
    val check = requireNotNull(next.parleyCheck(engine))
    val settled = next.concludeInfluence(engine, cmd, dialogue, terms, check)
    return if (use.booleanValue() && settled.base.phase == CampaignPhase.PLAY) {
        settled.copy(parleyMindRevision = cmd.expected + 1)
    } else {
        settled
    }
}

private fun CampaignSessionV2.concludeInfluence(
    engine: CampaignBattle,
    cmd: CampaignCommand,
    dialogue: ParleyMind,
    terms: InfluenceTerms,
    check: TestResult?,
): CampaignSessionV2 {
    val next = remember(cmd, terms, dialogue.offer.line, dialogue.lines, check)
    if (!terms.ceasefire || (terms.reception != Reception.WILLING && check?.success != true)) return next
    val group = next.groupEncounter(engine) ?: return next
    if (!group.canRatify()) return next
    val voters = group.voters()
    if (voters.isEmpty()) return next.withParty(engine.group.act(next, group, "RATIFY"))
    return next.handOver(dialogue.offer.copy(waiting = voters))
}

private fun CampaignSessionV2.parleyCheck(engine: CampaignBattle): TestResult? {
    val group = groupEncounter(engine)
    val duel = encounter(engine)
    val frame = group?.frame ?: requireNotNull(duel).frame
    require(frame.next.raw == base.active && (group?.actors?.get(base.active) ?: duel?.actor) == actor())
    return frame.state.test
}

private data class InfluenceStep(val terms: InfluenceTerms, val faces: List<ThrownFace>)

private fun CampaignSessionV2.influenceStep(boosted: Boolean = false): InfluenceStep {
    val order = if (boosted) BattleOrder.INFLUENCE_MIND else BattleOrder.INFLUENCE
    battle?.let {
        val step = it.decisions.last()
        require(step.order == order && it.initial.hero == base.active)
        return InfluenceStep(requireNotNull(step.influence), step.rolls)
    }
    val log = requireNotNull(party).decisions
    val step = if (boosted && log.last().key == "RATIFY") log[log.lastIndex - 1] else log.last()
    require(step.key == order.name && step.owner == base.active)
    return InfluenceStep(requireNotNull(step.influence), step.rolls)
}

internal fun CampaignSessionV2.validateParleyMind(engine: CampaignBattle) {
    if (parleyMind == null && parleyMindRevision == null) return
    require(listOfNotNull(parleyMind, parleyMindRevision, tacticalMind, mindResult, windResult).size == 1)
    require(base.phase == CampaignPhase.PLAY && listOfNotNull(base.pending, base.plan, base.lastRoll).isEmpty())
    require(listOfNotNull(activity, finale, rally, rest, pack?.offer, requireNotNull(parleys).pending).isEmpty())
    require(journey?.awaitingDecision() != true)
    val test = requireNotNull(parleyCheck(engine))
    require(test.trigger.source.raw == base.active)
    if (parleyMind != null) validateOpenInfluence(engine, parleyMind, test) else validateResolvedInfluence(test)
}

private fun CampaignSessionV2.validateOpenInfluence(engine: CampaignBattle, mind: ParleyMind, test: TestResult) {
    val offer = mind.offer
    val step = influenceStep()
    require(mind.openedAt in 1..base.revision)
    require(requireNotNull(parleys).attempts.all { it.revision < mind.openedAt })
    require(test.allowsMind() && step.terms.reception == Reception.HESITANT)
    require(offer.waiting.isEmpty() && offer.line.kind == MoveKind.FREE && offer.line.seat == base.active)
    require(offer.recipient == step.terms.recipient && offer.ceasefire == step.terms.ceasefire)
    require(base.answer == null && step.faces.first().sides == 20)
    val sheet = sheet(engine.armorTable)
    require(requireNotNull(sheet.wind).canThink(actor().toCombatant(sheet)))
}

private fun CampaignSessionV2.validateResolvedInfluence(test: TestResult) {
    val step = influenceStep(boosted = true)
    val attempt = requireNotNull(parleys).attempts.last()
    require(attempt.revision == parleyMindRevision && attempt.position == base.story.history.lastIndex)
    require(attempt.terms == step.terms && attempt.agreed == test.success && attempt.total == test.total)
    require(base.story.history.last().hero.seat == base.active && step.faces.single().sides == 10)
}

internal fun CampaignSessionV2.parleyMindView(engine: CampaignBattle): Map<String, Any> {
    if (parleyMind == null && parleyMindRevision == null) return emptyMap()
    val test = requireNotNull(parleyCheck(engine))
    val total = requireNotNull(test.total)
    val dc = requireNotNull(test.targetNumber)
    if (parleyMind == null) {
        val face = influenceStep(boosted = true).faces.single().result
        val result = mapOf("face" to face, "total" to total, "dc" to dc, "spent" to test.success)
        return mapOf("parleyMindResult" to result)
    }
    val step = influenceStep()
    val visible = mapOf(
        "roll" to requireNotNull(test.natural),
        "dice" to step.faces.takeWhile { it.sides == 20 }.map { it.result },
        "total" to total,
        "dc" to dc,
        "skill" to step.terms.skill.name,
        "person" to residents.person(step.terms.recipient, base.story.world),
        "words" to parleyMind.offer.line.words,
        "ceasefire" to step.terms.ceasefire,
    )
    return mapOf("parleyMind" to visible)
}
