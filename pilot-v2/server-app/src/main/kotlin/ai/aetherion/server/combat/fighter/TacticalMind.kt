package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort

/** The check is unresolved until its owner accepts or declines. The two consequences remain in base.plan. */
@JvmRecord
internal data class TacticalMindWindow(val roll: Int, val dice: List<Int>, val total: Int) {
    init {
        require(dice.size in 1..2 && dice.all { it in 1..20 } && roll in dice)
    }

    fun failedCheck() = CharacterCheckResult(roll, total, false, dice)
}

@JvmRecord
internal data class MindResult(val face: Int, val spent: Boolean) {
    init {
        require(face in 1..10)
    }
}

internal fun CampaignSessionV2.attemptCheck(sheet: CharacterSheet, catalog: SqliteCatalogAdapter, dice: DicePort): CampaignSessionV2 {
    val proposal = requireNotNull(base.plan)
    val check = sheet.rollCheck(proposal.skill, proposal.ability, proposal.dc, dice, catalog, actor())
    if (!check.success && sheet.wind?.canThink(actor().toCombatant(sheet)) == true) {
        return copy(
            base = base.copy(answer = null, lastRoll = null),
            tacticalMind = TacticalMindWindow(check.roll, check.dice, check.total),
        )
    }
    return settleOrOfferBardic(TacticalMindWindow(check.roll, check.dice, check.total))
}

internal fun CampaignSessionV2.decideMind(cmd: CampaignCommand, sheet: CharacterSheet, dice: DicePort): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.TACTICAL_MIND)
    cmd.fields("use")
    val use = cmd.input.path("use")
    require(use.isBoolean)
    val pending = requireNotNull(tacticalMind)
    val check = pending.failedCheck()
    if (!use.booleanValue()) return settleOrOfferBardic(pending)
    val feature = requireNotNull(sheet.wind)
    val next = feature.tacticalMind(actor().toCombatant(sheet), pending.total, requireNotNull(base.plan).dc, dice)
    if (!next.success) return settleOrOfferBardic(pending, next.face)
    val resolved = check.copy(total = next.total, success = next.success, dice = pending.dice + next.face)
    return copy(
        base = base.resolveCheck(resolved),
        actors = if (next.success) actors + (cmd.seat to actor().update(next.actor)) else actors,
        tacticalMind = null,
        mindResult = MindResult(next.face, next.success),
    )
}

internal fun CampaignSessionV2.validateWind(engine: CampaignBattle) {
    val count = listOfNotNull(tacticalMind, windResult, mindResult).size
    if (count == 0) return
    require(count == 1)
    require(base.phase == CampaignPhase.PLAY && finale == null && base.active in actors)
    val sheet = sheet(engine.armorTable)
    val window = tacticalMind
    if (window != null) {
        validateMindWindow(engine, sheet, window)
    } else {
        require(freeForDecision(engine) && sheet.wind != null)
        windResult?.let { validateWindResult(it, sheet) }
        mindResult?.let { validateMindResult(it, sheet) }
    }
}

private fun CampaignSessionV2.validateWindResult(result: WindResult, sheet: CharacterSheet) {
    val feature = requireNotNull(sheet.wind)
    val unit = actor().toCombatant(sheet)
    require(result.healed <= result.face + sheet.level.value && unit.actor.hp.value > result.healed)
    require(result.healed == result.face + sheet.level.value || unit.actor.hp == unit.actor.maxHp)
    require(feature.uses(unit).left < feature.maximum && !unit.unableToAct)
}

private fun CampaignSessionV2.validateMindWindow(engine: CampaignBattle, sheet: CharacterSheet, window: TacticalMindWindow) {
    require(activity == null && rest == null && rally == null && pack?.offer == null && parleys?.pending == null)
    require(journey?.awaitingDecision() != true && base.lastRoll == null)
    require(requireNotNull(sheet.wind).canThink(actor().toCombatant(sheet)))
    require(battle?.let { requireNotNull(encounter(engine)).ended } != false)
    require(party?.let { requireNotNull(groupEncounter(engine)).outcome != null } != false)
    val observed = engine.replayCheck(sheet, actor(), requireNotNull(base.plan), window.dice)
    require(observed == window.failedCheck())
}

private fun CampaignSessionV2.validateMindResult(result: MindResult, sheet: CharacterSheet) {
    val check = requireNotNull(base.lastRoll)
    require(sheet.level.value >= 2 && check.dice.size in 2..3 && check.dice.last() == result.face)
    require(check.roll in check.dice.dropLast(1) && check.dice.dropLast(1).all { it in 1..20 })
    require(check.total.toLong() - result.face < check.dc && check.success == (check.total >= check.dc))
    require(result.spent == check.success)
    val balance = requireNotNull(sheet.wind).uses(actor().toCombatant(sheet))
    require(if (result.spent) balance.left < balance.maximum else balance.left > 0)
}
