package ai.aetherion.server

/** A shared question does not grant access to the other players' personal ledgers. */
internal object CampaignDeedQuestion {
    private val performed = Regex(
        """(?iuU)\b(?:кто (?:из нас |уже )?(?:помог(?:ал|ла|ли)?|оказал[аи]? помощь)|""" +
            """кому (?:мы|я) (?:уже )?помог(?:ал[аи]?|ла|ли)?|who (?:has )?helped|who(?:m)? did (?:we|i) help)\b""",
    )
    private val decisions = Regex("""(?iuU)\b(?:дел[аоу]?|предложени\p{L}*|задани\p{L}*|поручени\p{L}*|quests?|jobs?|offers?)\b""")

    fun answer(game: CampaignSessionV2, line: HeroLine): Narration? {
        if (line.kind != MoveKind.QUESTION || !performed.containsMatchIn(line.words)) return null
        val story = game.base.story
        if (game.residents.mentioned(story.world, line.words).isNotEmpty()) return null
        val own = game.myDeeds()
        val latest = own.lastOrNull()
        val evidence = if (latest == null) {
            "В вашем личном журнале нет подтверждённой помощи."
        } else {
            val site = game.district(latest.place)
            val result = story.history[latest.position].hero
            val who = story.group.heroes.single { it.seat == result.seat }.character
            val recipient = site.resident(latest.recipient).take(60)
            val words = result.words.take(120) + if (result.words.length > 120) "…" else ""
            "Помощь оказана. Герой — $who. Получатель — $recipient. Ваши слова — «$words». Всего таких записей у вас — " + own.size + "."
        }
        val scope = if (story.group.heroes.size > 1) " О поступках других героев нужно спросить их самих." else ""
        val summary = if (decisions.containsMatchIn(line.words)) " " + choices(story) else ""
        return Narration(NarrationKind.ANSWER, evidence + scope + summary, "")
    }

    private fun choices(story: Evening): String {
        val progress = story.progress()
        return ThreadName.entries.joinToString(" ") { thread ->
            val title = if (thread == ThreadName.CENTRAL) "Основное дело" else "Побочное дело"
            val recorded = progress.values.mapNotNull { it[thread] }
            val accepted = recorded.count { it == MoveKind.FOLLOW }
            val refused = recorded.count { it == MoveKind.DECLINE }
            "$title — принято $accepted, отказов $refused, без решения " + (story.group.heroes.size - recorded.size) + "."
        }
    }
}
