package ai.aetherion.server

/** A player asking about past speech must never receive a model-invented promise. */
internal object PersonalPromiseQuestion {
    private val question = Regex(
        """(?iuU)(?:кому я (?:уже )?(?:по)?обещал[аи]?(?: помочь)?|что я (?:по)?обещал[аи]?|""" +
            """(?:who|whom) did I promise(?: to help)?|what did I promise)\s*[?.!]?""",
    )
    private val mention = Regex("""(?iuU)\b(?:обещаю|обещал[аи]?|пообещал[аи]?|даю слово|клянусь|promise[ds]?|swear|pledge[ds]?)\b""")

    fun answer(state: CampaignSessionV2, line: HeroLine): Narration? {
        if (line.kind != MoveKind.QUESTION || !question.matches(line.words.trim())) return null
        val quotes = state.withoutPrivateAid().base.story.history.asReversed().asSequence()
            .map { it.hero }
            .filter { it.seat == line.seat && mention.containsMatchIn(it.words) }
            .take(2)
            .map { "«" + it.words + "»" }
            .toList()
        val reply = if (quotes.isEmpty()) {
            "В открытом журнале я не нашёл ваших слов об обещании. Кому вы собирались помочь?"
        } else {
            quoteReply(quotes)
        }
        return Narration(NarrationKind.ANSWER, reply, "")
    }

    private fun quoteReply(quotes: List<String>): String {
        val text = StringBuilder("Ваши слова в журнале. Они сами по себе не подтверждают обязательство.")
        for (quote in quotes) {
            if (text.length + quote.length + 1 <= 600) text.append(' ').append(quote)
        }
        return text.toString()
    }
}
