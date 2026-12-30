package ai.aetherion.server

/** A model may still propose a negotiation when the speaker is discussing their own class feature.
 * An explicit addressee keeps the ordinary negotiation path. A name match never authorizes a move.
 */
private val windMention = Regex("""(?iuU)\b(?:(?:второ(?:е|го|му|м)|вторым) дыхани(?:ем|[еяюи])|second wind)\b""")

private val surgeMention = Regex("""(?iuU)\b(?:всплеск(?:а|у|ом|е)? действий|action surge)\b""")

internal fun CampaignSessionV2.reviewFighterOrder(line: HeroLine, proposed: String?): String? {
    val text = SceneResidents.normalizeName(line.words)
    if (proposed == null) return null
    val features = buildList {
        if (windMention.containsMatchIn(text)) add(BattleOrder.SECOND_WIND.name)
        if (surgeMention.containsMatchIn(text)) add(BattleOrder.ACTION_SURGE.name)
    }
    if (features.isEmpty()) return proposed
    val addressed = residents.mentioned(base.story.world, text).isNotEmpty()
    if (addressed && proposed !in setOf(BattleOrder.SECOND_WIND.name, BattleOrder.ACTION_SURGE.name)) return proposed
    if (SceneResidents.hasExclusion(text) || '?' in text) return null
    return proposed.takeIf { it == features.singleOrNull() }
}

/** Only a whole, unqualified end-turn utterance. Recognition opens the usual confirmation and never executes it. */
internal fun HeroLine.endTurnOnly(): Boolean {
    if (kind != MoveKind.FREE || thread != null) return false
    val request = SceneResidents.normalizeName(words).lowercase().trimEnd('.', '!', '?', '…')
    return request in setOf("завершаю ход", "завершить ход", "заканчиваю ход", "end turn", "end my turn", "i end my turn")
}
