package ai.aetherion.server

import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.ArcaneRecovery

/** The choice is made at the end of a completed short rest. Empty input declines it. */
internal fun CampaignSessionV2.finishArcaneRest(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    require(rest != null && cmd.verb == CampaignVerb.REST_FINISH)
    if (cmd.input.isEmpty) return copy(rest = null)
    cmd.fields("recover")
    val selection = cmd.input.path("recover")
    require(selection.isObject && !selection.isEmpty)
    val slots = selection.fields().asSequence().associate { (circle, count) ->
        require(circle.matches(Regex("[1-5]")))
        require(count.isIntegralNumber && count.canConvertToInt() && count.intValue() > 0)
        SpellCircle(circle.toInt()) to SlotCount(count.intValue())
    }
    val recovered = CampaignRest.recoverArcane(sheet(engine.armorTable), actor(), slots)
    return copy(actors = actors + (base.active to recovered), rest = null)
}

internal fun arcaneRestView(sheet: CharacterSheet, actor: ActorRuntimeState): Map<String, Any> {
    if (sheet.basis != ClassBasis.WIZARD) return emptyMap()
    val feature = ArcaneRecovery(sheet.level)
    if (feature.uses(actor.toCombatant(sheet)).left == 0) return emptyMap()
    val slots = actor.slots.filter { it.used > 0 && it.circle <= minOf(5, feature.budget) }
        .map { mapOf("circle" to it.circle, "used" to it.used) }
    return if (slots.isEmpty()) emptyMap() else mapOf("arcane" to mapOf("budget" to feature.budget, "slots" to slots))
}
