package ai.aetherion.server

private val handsNamePattern = Regex("""(?iuU)\b(?:(?:воз|на)ложени(?:ем|[еяюи]) рук|lay[ -]on[ -]hands)\b""")

/** Discussing a feature must not open a negotiation or pick a target or price on the player's behalf. */
internal fun CampaignSessionV2.handsClarification(line: HeroLine, language: RuleLanguage): CampaignSessionV2? {
    if (line.kind != MoveKind.FREE || line.thread != null || !handsOpen()) return null
    if (base.story.group.heroes.single { it.seat == line.seat }.basis != ClassBasis.PALADIN) return null
    val words = SceneResidents.normalizeName(line.words)
    if (!handsNamePattern.containsMatchIn(words) || residents.mentioned(base.story.world, words).isNotEmpty()) return null
    val help = when (language) {
        RuleLanguage.RU ->
            "Возложение рук требует касания и в бою тратит бонусное действие. " +
                "Обычное действие не расходуется. Вы пока ничего не потратили."
        RuleLanguage.EN ->
            "Lay on Hands requires touch and uses a Bonus Action in combat. " +
                "It does not cost an action. Nothing has been spent."
    }
    return copy(base = base.copy(answer = Narration(NarrationKind.ASK, help, "")))
}
