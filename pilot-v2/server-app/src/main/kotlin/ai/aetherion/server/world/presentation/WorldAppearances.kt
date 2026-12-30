package ai.aetherion.server

import ai.aetherion.rules.MonkCost
import com.fasterxml.jackson.databind.JsonNode

/**
 * Optional action identities for artistic presentation in [WorldTerms], separate from personal [featureKeys].
 * A name grants no class feature or attack. Worlds without these entries remain valid, including older saves.
 */
internal enum class WorldActionAppearance { RECKLESS_ATTACK, MARTIAL_ARTS, FLURRY_OF_BLOWS }

private val actionAlphabets = mapOf(
    "RU" to Regex("[А-Яа-яЁё .,;:!?«»„“”'’()—–-]+"),
    "EN" to Regex("[A-Za-z .,;:!?“”'’()—–-]+"),
)

/**
 * Validates a complete description map for the world's named non-class identities.
 * Lines use the selected language's alphabet and contain no numeric mechanics; this validates form, not rule truth.
 */
internal fun requireAppearances(locale: String, names: Map<String, String>, lines: Map<String, String>) {
    require(lines.isNotEmpty() && lines.keys == names.keys.filterNot { it.startsWith("class") }.toSet())
    require(lines.values.map { it.lowercase() }.distinct().size == lines.size)
    lines.values.forEach { line ->
        require(line.length in 12..132 && line == line.trim() && actionAlphabets.getValue(locale).matches(line))
        require(line.split(' ').count { word -> word.any { it.isLetter() } } >= 2)
    }
}

/** Reads string entries; [WorldTerms] applies identity, language and completeness checks through [requireAppearances]. */
internal fun readAppearances(node: JsonNode): Map<String, String> {
    require(node.isObject && node.size() in 1..144)
    return node.fields().asSequence().associate { (key, value) -> key to requireNotNull(value.textValue()) }
}

/**
 * Derives presentation from the mechanically validated transition into this [CampaignSessionV2].
 *
 * [before] identifies newly executed decisions; [cmd] never supplies a localized alias to reverse-resolve.
 * REVEAL preserves the previous applied identity. Missing optional descriptions and completed campaigns yield null;
 * callers must still apply the ordinary private-phone projection before returning this state to a player.
 */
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

/**
 * Finds only an appended battle decision relative to [before], excluding stale decisions and another party actor's move.
 * The target suffix is removed for presentation; target identity and attack validity remain with the battle journal.
 */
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
    val reckless = WorldActionAppearance.RECKLESS_ATTACK.name
    if (order.startsWith(RECKLESS_PREFIX) && base.story.group.worldTerms?.appearances?.containsKey(reckless) == true) {
        return reckless
    }
    return displayedOrder(order.removePrefix(RECKLESS_PREFIX), before.equipped[seat])
}

/** Maps an already executed typed choice; weapon-based Martial Arts retains the equipped weapon's identity. */
private fun displayedOrder(order: String, weapon: HeldWeapon?): String? {
    val martial = monkOrdersByKey[order.removePrefix("ACCEPT_")]?.let(monkChoices::getValue)
    if (martial != null) return if (martial.weapon) weapon?.id else martial.appearance().name
    return when {
        order in setOf("CURE", "CURE_SELF") -> CampaignSpell.touchHealing.id
        order in setOf("RAGE", "EXTEND_RAGE") -> "RAGE"
        order in setOf("SECOND_WIND", "LAY_ON_HANDS", "SNEAK_ATTACK") -> order
        order in setOf("WEAPON", "WEAPON_2H", "ACCEPT_WEAPON", "ACCEPT_WEAPON_2H") -> weapon?.id
        else -> CampaignSpell.entries.firstOrNull { it.name == order }?.id
    }
}

/** Shares [MonkCost] classification with execution without recomputing payment or granting a follow-up strike. */
private fun MonkChoice.appearance() = when (cost) {
    MonkCost.ACTION, MonkCost.BONUS -> WorldActionAppearance.MARTIAL_ARTS
    MonkCost.FLURRY, MonkCost.FOLLOW -> WorldActionAppearance.FLURRY_OF_BLOWS
}
