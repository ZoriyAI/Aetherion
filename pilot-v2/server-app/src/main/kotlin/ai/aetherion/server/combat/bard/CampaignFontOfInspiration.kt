package ai.aetherion.server

import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.CombatState

/**
 * Adapts the existing Bardic Inspiration rule to an explicit, player-selected free-scene slot exchange.
 * The rule owns level, capacity and slot eligibility; this adapter owns campaign timing and seat identity.
 * No spell is cast, action spent, clock advanced, or new persisted field introduced.
 */
internal fun CampaignSessionV2.fontCircles(engine: CampaignBattle): List<Int> {
    if (base.phase != CampaignPhase.PLAY || base.active !in actors || finale != null) return emptyList()
    if (!freeForDecision(engine)) return emptyList()
    if (bardicOffer != null || tacticalMind != null) return emptyList()
    val sheet = sheet(engine.armorTable)
    return sheet.bardic?.recoverySlots(actor().toCombatant(sheet)).orEmpty().map { it.value }
}

/**
 * Validates exact input before delegating payment to [ai.aetherion.rules.BardicInspiration.recoverWithSlot].
 * The dispatcher persists the resulting existing slot and feature counters under its normal operation identity.
 * Active battles are outside this command's admitted scope and cannot be silently mutated through it.
 */
internal fun CampaignSessionV2.recoverFont(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(cmd.verb == CampaignVerb.FONT_OF_INSPIRATION && cmd.seat == base.active)
    cmd.fields("circle")
    val selected = cmd.input.path("circle")
    require(selected.isIntegralNumber && selected.canConvertToInt())
    val circle = selected.intValue()
    require(circle in fontCircles(engine))
    val sheet = sheet(engine.armorTable)
    val unit = actor().toCombatant(sheet)
    val before = CombatState(mapOf(sheet.hero to unit))
    val after = requireNotNull(sheet.bardic).recoverWithSlot(before, sheet.hero, SpellCircle(circle))
    return copy(actors = actors + (base.active to actor().update(after.fighters.getValue(sheet.hero))))
}

/** Only the current free-scene decision exposes slot circles; an absent offer grants no command authority. */
internal fun CampaignSessionV2.fontView(engine: CampaignBattle, free: Boolean): Map<String, Any> {
    val circles = if (free) fontCircles(engine) else emptyList()
    return if (circles.isEmpty()) emptyMap() else mapOf("canFontOfInspiration" to circles)
}
