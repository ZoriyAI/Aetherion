package ai.aetherion.server

/** A model may still propose a negotiation when the speaker is discussing their own class feature.
 * An explicit addressee keeps the ordinary negotiation path. A name match never authorizes a move.
 */
private val windMention = Regex("""(?iuU)\b(?:(?:второ(?:е|го|му|м)|вторым) дыхани(?:ем|[еяюи])|second wind)\b""")

internal fun CampaignSessionV2.reviewFighterOrder(line: HeroLine, proposed: String?): String? {
    val text = SceneResidents.normalizeName(line.words)
    if (proposed == null || !windMention.containsMatchIn(text)) return proposed
    val addressed = residents.mentioned(base.story.world, text).isNotEmpty()
    if (addressed && proposed != BattleOrder.SECOND_WIND.name) return proposed
    if (SceneResidents.hasExclusion(text) || '?' in text) return null
    return proposed.takeIf { it == BattleOrder.SECOND_WIND.name }
}
