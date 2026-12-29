package ai.aetherion.server

/** Reject explicit second-person choices, not observations, possibilities or a resident's quoted speech. */
internal object PlayerNarrationGuard {
    private val action = Regex(
        """(?:^|[;:]|,\s*(?:и|а|and|then)\b)\s*(?:(?:теперь|затем|после этого|now|then|finally)\s+)?""" +
            """(?:(?:вы|ты)\s+(?:(?:уже|молча|тихо|быстро|сразу|вс[её]-таки|наконец|теперь|тоже|вместе|тут же)\s+){0,2}(?:""" +
            """соглашаешься|соглашаетесь|согласились|согласился|согласилась|""" +
            """уходишь|уходите|ушли|ушёл|ушел|ушла|решаешь|решаете|решили|решил|решила|""" +
            """берёшь|берешь|берёте|берете|взяли|взял|взяла|отдаёшь|отдаешь|отдаёте|отдаете|""" +
            """открываешь|открываете|обещаешь|обещаете|платишь|платите|""" +
            """атакуешь|атакуете|нападаешь|нападаете|входишь|входите|""" +
            """выбираешь|выбираете|отказываешься|отказываетесь|подписываешь|подписываете|""" +
            """идёшь|идешь|идёте|идете|следуешь|следуете|отправляешься|отправляетесь""" +
            """)|you\s+(?:all\s+)?(?:(?:have|had|already|now|then|finally|silently|quietly|immediately)\s+){0,3}(?:""" +
            """agree|agreed|leave|left|decide|decided|take|took|give|gave|open|opened|accept|accepted|""" +
            """promise|promised|pay|paid|attack|attacked|enter|entered|follow|followed|refuse|refused|""" +
            """choose|chose|hand|handed|drop|dropped|sign|signed|walk|walked|step|stepped|go|went""" +
            """))(?![\p{L}\p{N}_])""",
        RegexOption.IGNORE_CASE,
    )
    private val reportedSpeech = Regex(
        """(?:говорит|сказал[аи]?|спрашивает|отвечает|says|said|asks|replies)\s*:\s*$""",
        RegexOption.IGNORE_CASE,
    )

    fun authorsAction(narration: Narration): Boolean = listOf(narration.reply, narration.development).any(::authorsAction)

    internal fun authorsAction(text: String): Boolean {
        val visible = outsideQuotes(SceneResidents.normalizeName(text))
        // A question offers a decision to the player, rather than asserting that it was made.
        return Regex("[^.!?…]+[.!?…]?").findAll(visible).any { sentence ->
            val clause = sentence.value.trim()
            !clause.endsWith('?') &&
                action.findAll(clause).any { match ->
                    !reportedSpeech.containsMatchIn(clause.take(match.range.first).trimEnd(':', ' ')) &&
                        !reportedSpeech.containsMatchIn(clause.take(match.range.first + 1))
                }
        }
    }

    private fun outsideQuotes(text: String): String = buildString(text.length) {
        val closings = ArrayDeque<Char>()
        for (character in text) {
            if (closings.lastOrNull() == character) {
                closings.removeLast()
                append(' ')
            } else {
                val closing = when (character) {
                    '«' -> '»'
                    '“' -> '”'
                    '"' -> '"'
                    else -> null
                }
                if (closing != null) closings.addLast(closing)
                append(if (closings.isEmpty()) character else ' ')
            }
        }
    }
}
