package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

private val actionAlphabets = mapOf(
    "RU" to Regex("[А-Яа-яЁё .,;:!?«»„“”'’()—–-]+"),
    "EN" to Regex("[A-Za-z .,;:!?“”'’()—–-]+"),
)

internal fun requireAppearances(locale: String, names: Map<String, String>, lines: Map<String, String>) {
    require(lines.isNotEmpty() && lines.keys == names.keys.filterNot { it.startsWith("class") }.toSet())
    require(lines.values.map { it.lowercase() }.distinct().size == lines.size)
    lines.values.forEach { line ->
        require(line.length in 12..132 && line == line.trim() && actionAlphabets.getValue(locale).matches(line))
        require(line.split(' ').count { word -> word.any { it.isLetter() } } >= 2)
    }
}

internal fun readAppearances(node: JsonNode): Map<String, String> {
    require(node.isObject && node.size() in 1..144)
    return node.fields().asSequence().associate { (key, value) -> key to requireNotNull(value.textValue()) }
}

/** The key comes only from an executed transition. No lookup by spoken words or model suggestions. */
internal fun CampaignSessionV2.appliedTerm(before: CampaignSessionV2?, cmd: CampaignCommand): String? {
    val lines = base.story.group.worldTerms?.appearances ?: return null
    if (before == null || finale != null) return null
    val key = if (cmd.verb == CampaignVerb.REVEAL) before.actionTerm else resolvedTerm(before, cmd)
    return key?.takeIf(lines::containsKey)
}

private val rolling = setOf(CampaignVerb.ROLL, CampaignVerb.TACTICAL_MIND, CampaignVerb.BARDIC_DECISION)
private val fighting = setOf(CampaignVerb.BATTLE, CampaignVerb.REACT, CampaignVerb.SPEAK)

private fun CampaignSessionV2.resolvedTerm(before: CampaignSessionV2, cmd: CampaignCommand): String? = when (cmd.verb) {
    in rolling -> if (base.lastRoll != null) before.base.plan?.skill?.name else battleTerm(before, cmd.seat)
    CampaignVerb.RAGE, CampaignVerb.EXTEND_RAGE -> "RAGE"
    CampaignVerb.SECOND_WIND -> "SECOND_WIND"
    CampaignVerb.BARDIC_INSPIRATION -> "BARDIC_INSPIRATION"
    CampaignVerb.LAY_ON_HANDS -> "LAY_ON_HANDS"
    in fighting -> battleTerm(before, cmd.seat)
    else -> null
}

internal fun CampaignSessionV2.latestBattleOrder(before: CampaignSessionV2, seat: String): String? {
    val partyMove = party?.decisions?.takeIf { it.size > before.party?.decisions.orEmpty().size }
        ?.lastOrNull()?.takeIf { it.owner == seat }?.key
    val duelMove = battle?.decisions?.takeIf { it.size > before.battle?.decisions.orEmpty().size }
        ?.lastOrNull()?.order?.name
    return (partyMove ?: duelMove)?.substringBefore(':')
}

private fun CampaignSessionV2.battleTerm(before: CampaignSessionV2, seat: String): String? {
    if (rageReceipt != null) return "RAGE"
    val order = latestBattleOrder(before, seat) ?: return null
    if (order.startsWith(RECKLESS_PREFIX) && base.story.group.worldTerms?.appearances?.containsKey("RECKLESS_ATTACK") == true) {
        return "RECKLESS_ATTACK"
    }
    return displayedOrder(order.removePrefix(RECKLESS_PREFIX), before.equipped[seat])
}

private fun displayedOrder(order: String, weapon: HeldWeapon?): String? = when {
    order in setOf("CURE", "CURE_SELF") -> "spell:cure-wounds"
    order in setOf("RAGE", "EXTEND_RAGE") -> "RAGE"
    order in setOf("SECOND_WIND", "LAY_ON_HANDS", "SNEAK_ATTACK") -> order
    order in setOf("WEAPON", "WEAPON_2H", "ACCEPT_WEAPON", "ACCEPT_WEAPON_2H") ||
        order.startsWith("ART_WEAPON_") ||
        order.startsWith("ACCEPT_ART_WEAPON_") -> weapon?.id
    else -> CampaignSpell.entries.firstOrNull { it.name == order }?.id
}
