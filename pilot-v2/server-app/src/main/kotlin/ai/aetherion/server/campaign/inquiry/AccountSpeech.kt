package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** A speech act proves who spoke, never that the speaker's claim is true or the listener agreed. */
internal object AccountSpeech {
    private const val LIMIT = 600

    fun record(state: CampaignSessionV2, line: HeroLine, source: RelatedOutcome, director: StoryPort): CampaignSessionV2? {
        val data = mapOf("current" to line.words, "scopeOnly" to true)
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(data))
        val scope = modelOutput {
            require(raw.length in 2..128)
            val tree = trialJson.readTree(raw)
            require(tree.isObject && tree.size() == 1)
            tree.path("scope").textValue().also { require(it in listOf("PLAY", "WORDS", "OFFER")) }
        }
        if (scope == "PLAY") return null
        val story = state.base.story
        val note = PublicRemark(story.history.size, source.position - 1)
        val reply = if (scope == "OFFER") {
            "Новые условия пока не согласованы. Хотите обсудить их с собеседником?"
        } else {
            "Каждый решает за себя. Если хотите ещё что-то сделать, назовите следующий ход."
        }
        val result = Narration(NarrationKind.SCENE, reply, quote(story, line, line.words.length))
        return state.copy(base = state.base.respond(line, director, "", result), remarks = state.remarks.orEmpty() + note)
    }

    fun recall(state: CampaignSessionV2, source: RelatedOutcome): Narration? {
        val story = state.base.story
        val lines = state.remarks.orEmpty().asReversed().asSequence()
            .filter { it.source == source.position - 1 }
            .map { story.history[it.position].hero }
            .distinctBy { it.seat }.take(story.group.heroes.size).toList()
        if (lines.isEmpty()) return null
        val answer = excerpts(source.development, story, lines)
        return Narration(NarrationKind.ANSWER, answer, "")
    }

    /** Reserve room for every speaker, including a dissenting voice followed by a long speech. */
    private fun excerpts(terms: String, story: Evening, lines: List<HeroLine>): String {
        val caution = " Слова одного героя не означают согласия остальных."
        val budget = LIMIT - caution.length
        val quotes = lines.map { quote(story, it, it.words.length) }
        val available = budget - quotes.sumOf { it.length + 1 }
        val text = StringBuilder(clip(terms, maxOf(budget / 3, available)))
        val sizes = IntArray(lines.size)
        var remaining = budget - text.length - lines.size
        for ((used, index) in quotes.indices.sortedBy { quotes[it].length }.withIndex()) {
            sizes[index] = minOf(quotes[index].length, remaining / (lines.size - used))
            remaining -= sizes[index]
        }
        for ((index, line) in lines.withIndex()) {
            val prefix = quotes[index].length - line.words.length
            text.append(' ').append(quote(story, line, sizes[index] - prefix))
        }
        return text.append(caution).toString()
    }

    private fun quote(story: Evening, line: HeroLine, length: Int): String {
        val actor = story.group.heroes.single { it.seat == line.seat }
        return "${actor.character} (${line.seat}) — «${clip(line.words, length)}»"
    }

    private fun clip(text: String, limit: Int): String {
        if (text.length <= limit) return text
        val end = if (text[limit - 2].isHighSurrogate()) limit - 2 else limit - 1
        return text.take(end) + "…"
    }
}
