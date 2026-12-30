package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.PassageEngine
import ai.aetherion.rules.Trigger

internal val rebukeOrders = listOf(BattleOrder.HELLISH_REBUKE.name, BattleOrder.DECLINE_REBUKE.name)

/** Keeps historical accept/decline orders while validating the submitted catalog prototype by resolution. */
internal fun CampaignCommand.rebukeDecision(): BattleOrder {
    fields("accept", "spell")
    require(CampaignSpell.entries.singleOrNull { it.id == text("spell") }?.resolution is DamageReaction)
    require(input.path("accept").isBoolean)
    return if (input.path("accept").booleanValue()) BattleOrder.HELLISH_REBUKE else BattleOrder.DECLINE_REBUKE
}

internal fun CampaignBattleFrame.requireDamageResponse(key: String, terms: InfluenceTerms?, hands: HandsChoice?) {
    if (rebuke != null) require(key in rebukeOrders && terms == null && hands == null)
}

internal fun CampaignBattleFrame.rebukeView(): Map<String, Any> {
    rebuke?.let {
        return mapOf("rebuke" to mapOf("attacker" to it.attacker.raw, "damage" to it.damage, "dc" to it.dc))
    }
    val saved = rebukeResult ?: return emptyMap()
    return mapOf(
        "rebukeResult" to mapOf(
            "target" to saved.target.raw,
            "dc" to saved.dc,
            "success" to saved.success,
            "automaticFailure" to saved.automaticFailure,
            "damage" to saved.damage,
        ),
    )
}

/** Only an unambiguous known reaction can pause passage; the executor checks its current legality. */
internal fun rebukeResponders(sheets: Collection<CharacterSheet>): Set<ActorId> =
    sheets.filter { sheet -> sheet.spells.count { it.resolution is DamageReaction } == 1 }.map { it.hero }.toSet()

/** Called only for a confirmed hostile damage event, never for the previous frame's impact. */
internal fun CampaignBattleFrame.afterHostileHit(
    trigger: Trigger,
    victim: CharacterSheet?,
    casting: CampaignCasting,
): CampaignBattleFrame {
    if (victim == null || victim.hero != trigger.target || state.awaitingConcentration != null) return this
    val damage = state.impact?.taken ?: return this
    val offer = casting.rebuke.offer(victim, this, trigger.source, damage) ?: return this
    return copy(rebuke = offer)
}

/** A declined or unavailable response must not repeat the hit, skip a reactor or charge a second step. */
internal fun CampaignBattleFrame.checkPassageDamage(
    victim: CharacterSheet?,
    casting: CampaignCasting,
    engine: PassageEngine,
): CampaignBattleFrame {
    val trigger = passage?.pendingDamage ?: return this
    if (state.awaitingConcentration != null) return this
    val offered = afterHostileHit(trigger, victim, casting)
    return if (offered.rebuke == null) resumeStep(engine) else offered
}

internal fun CampaignBattleFrame.answerRebuke(
    sheet: CharacterSheet,
    key: String,
    casting: CampaignCasting,
    combat: CombatEngine,
): CampaignBattleFrame {
    require(key in rebukeOrders && next == sheet.hero)
    val ready = copy(hit = null, damage = null, healed = null, spellSave = null)
    val result = casting.rebuke.resolve(sheet, ready, combat, key == BattleOrder.HELLISH_REBUKE.name)
    return if (passage == null) result else result.resumeStep(PassageEngine(combat))
}

private fun CampaignBattleFrame.resumeStep(engine: PassageEngine): CampaignBattleFrame {
    val step = requireNotNull(passage)
    val next = engine.resumeAfterDamage(step, step.order.mover, step.state.version) { state }
    return copy(state = next.state, passage = next.takeUnless { it.completed || it.stopped })
}
