package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure

/**
 * Owns the comparison of public words through [CompanionSelection], never their fictional outcome.
 * [CampaignSpeech] retains the ordinary scene/rules path for NONE. Accepted quotes become a
 * [PublicRemark] reply, excluding them from achievements without asking a narrator to act for a hero.
 */
internal class CompanionReply(private val state: CampaignSessionV2, private val line: HeroLine, private val director: StoryPort) {
    fun compare(incoming: IncomingCompanion): CampaignSessionV2? {
        val scope = trialJson.writeValueAsString(
            buildMap {
                put("comparisonOnly", true)
                put("incomingCompanion", incoming)
                put("current", line.words)
            },
        )
        // Provider failures still propagate. An unusable optional comparison cannot veto an ordinary move.
        val raw = director.propose(StoryRole.ACTIVITY, scope)
        val answer = verifiedComparison(raw, incoming) ?: return null
        val result = state.afterNarration(line, director, "", answer)
        val position = state.base.story.history.size
        val note = PublicRemark(position, source = null, replyTo = position - 1)
        return result.copy(remarks = state.remarks.orEmpty() + note)
    }

    private fun verifiedComparison(raw: String, incoming: IncomingCompanion): Narration? = try {
        modelOutput {
            val choice = decodeStory(raw, CompanionSelection::class.java)
            val english = state.base.story.group.worldTerms?.locale == "EN"
            if (choice.kind == "NONE") null else choice.compare(incoming.words, line.words, english)
        }
    } catch (failure: StorageFailure.Unavailable) {
        if (failure.cause !is ProposalFailure) throw failure
        System.err.println("WARN COMPANION_COMPARISON_REJECTED reason=INVALID_PROPOSAL route=ORDINARY")
        null
    }
}

/**
 * Closed extraction DTO. SAME/DIFFERENT only gate comparison intent; neither is trusted as a verdict.
 * Each bounded quote must occur verbatim within its own speaker's words on whole-word boundaries.
 * Only lexical overlap is presented; synonyms, negation, reference and world truth remain unresolved.
 */
@JvmRecord
internal data class CompanionSelection(val kind: String, val first: String, val second: String) {
    init {
        require(kind in setOf("SAME", "DIFFERENT", "NONE"))
        if (kind == "NONE") {
            require(first.isEmpty() && second.isEmpty())
        } else {
            listOf(first, second).forEach { it.publicLine(120) }
        }
    }

    fun compare(previous: String, current: String, english: Boolean): Narration {
        val left = checkedWords(first, previous)
        val right = checkedWords(second, current)
        val wording = relation(left, right).label(english)
        val reply = if (english) "Earlier: “$first”. In reply: “$second”. $wording" else "Ранее: «$first». В ответе: «$second». $wording"
        val development = if (english) "Only the two public statements were compared." else "Сопоставлены только две открытые реплики."
        return Narration(NarrationKind.SCENE, reply, development)
    }

    /** Only complete fragments count. A word in a longer phrase can occur even when the statements disagree. */
    private fun relation(left: List<String>, right: List<String>): QuoteRelation {
        if (left == right) return QuoteRelation.EXACT
        val (shorter, longer) = if (left.size <= right.size) left to right else right to left
        if (longer.windowed(shorter.size).none { it == shorter }) return QuoteRelation.DIFFERENT
        return if (shorter.size == 1) QuoteRelation.WORD else QuoteRelation.PHRASE
    }

    private fun checkedWords(quote: String, source: String): List<String> {
        require(quote.trim() == quote)
        val part = "[\\p{L}\\p{M}\\p{N}_]"
        require(Regex("(?<!$part)${Regex.escape(quote)}(?!$part)").containsMatchIn(source))
        val words = Regex("$part+").findAll(SceneResidents.normalizeName(quote).lowercase()).map { it.value }.toList()
        require(words.isNotEmpty())
        return words
    }
}

/** Wording describes only the verified text, never the outcome of a move. */
private enum class QuoteRelation(private val ru: String, private val en: String) {
    EXACT("Названные слова совпадают.", "The selected words match."),
    WORD("Это слово прозвучало оба раза.", "That word was used both times."),
    PHRASE("Один фрагмент содержит другой.", "One wording contains the other."),
    DIFFERENT("Названные слова различаются.", "The selected words differ."),
    ;

    fun label(english: Boolean) = if (english) en else ru
}

/**
 * The directed-reply policy used by [CampaignFreeVoice]. Only the last visible SCENE pair is compared.
 * An unchanged observation, the same question and reading history never become a duplicate-response failure.
 * After one rejected repair, [unavailable] leaves the move unplayed and permits the phone to be passed.
 */
internal class CompanionRepetition(private val line: HeroLine, data: com.fasterxml.jackson.databind.JsonNode, source: String) {
    val directed = data.has("incomingCompanion") || data.has("companionRecipient")
    private val latest = trialJson.readTree(source).path("recent").lastOrNull { it.at("/gm/kind").asText() == "SCENE" }

    fun repeats(answer: Narration): Boolean {
        val previous = latest ?: return false
        if (!directed || answer.kind != NarrationKind.SCENE || previous.at("/hero/words").asText() == line.words) return false
        return answer.reply == previous.at("/gm/reply").asText() && answer.development == previous.at("/gm/development").asText()
    }

    fun unavailable(group: Company): Narration {
        val reason = if (group.worldTerms?.locale == "EN") {
            "The GM repeated the previous response. The move was not played. You can try again or pass the phone."
        } else {
            "Ведущий повторил прежний ответ. Ход не сыгран. Можно попробовать ещё раз или передать телефон."
        }
        return Narration(NarrationKind.ANSWER, reason, "")
    }
}

/** A failed repair after clarification is a notice. It must not trap the phone in a repeated question. */
internal fun CampaignSessionV2.afterNarration(line: HeroLine, director: StoryPort, context: String, answer: Narration): CampaignSessionV2 {
    if (answer.kind == NarrationKind.ANSWER) {
        return copy(base = base.copy(answer = answer, pending = null, plan = null, lastRoll = null))
    }
    return copy(base = base.respond(line, director, context, answer))
}
