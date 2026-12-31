package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.JsonNode

/**
 * Resolves one explicit party address for speech, mixed actions and replay. The addressee retains
 * their turn. [CompanionQuotation] admits embedded direct speech; [CompanionIntent] alone decides
 * whether the whole unresolved declaration contains an independent attempt.
 */
internal object CompanionSpeech {
    /** Only an entire quotation bypasses intent classification; an introduction can accompany an action. */
    fun record(state: CampaignSessionV2, line: HeroLine, director: StoryPort, clarification: JsonNode? = null): CampaignSessionV2? {
        val story = state.base.story
        val recipient = addressedHero(story.group, line) ?: return null
        if (otherHeroCalled(story.group, recipient, line) || residentCalled(state, recipient, line)) return null
        val quote = CompanionQuotation.parse(SceneResidents.normalizeName(line.words))
        val standaloneQuote = clarification == null && quote?.standalone == true
        if (!standaloneQuote && !CompanionIntent.wordsOnly(line, recipient, director, clarification)) return null
        val from = story.group.heroes.single { it.seat == line.seat }.character
        val target = recipient.character
        val response = if (story.group.worldTerms?.locale == "EN") {
            Narration(NarrationKind.SCENE, "$target, what do you say?", "$from spoke to $target. The reply is still open.")
        } else {
            Narration(NarrationKind.SCENE, "$target, что ответишь?", "Говорит $from. Ответить или нет, решает $target.")
        }
        val mark = PublicRemark(story.history.size, source = null, addressedTo = recipient.seat)
        return state.copy(base = state.base.respond(line, director, "", response), remarks = state.remarks.orEmpty() + mark)
    }

    /** Ask once on a directed failure; an unresolved original address also bounds a nameless follow-up. */
    fun clarify(group: Company, line: HeroLine, data: JsonNode): Narration? {
        if (data.has("incomingCompanion")) {
            if (data.has("clarification")) return unavailable(group)
            val question = if (group.worldTerms?.locale == "EN") {
                "Are you replying to your companion, taking an action, or both?"
            } else {
                "Вы отвечаете спутнику, действуете сами или хотите сделать и то и другое?"
            }
            return Narration(NarrationKind.ASK, question, "")
        }
        if (addressedHero(group, line) == null && !originalAddressed(group, line, data)) return null
        if (data.has("clarification")) return unavailable(group)
        val question = if (group.worldTerms?.locale == "EN") {
            "Other players decide for themselves. What does your hero do first?"
        } else {
            "Другие игроки решают за себя. Что ваш герой делает первым?"
        }
        return Narration(NarrationKind.ASK, question, "")
    }

    /** Only this speaker's original FREE declaration can establish an outgoing clarification scope. */
    private fun originalAddressed(group: Company, line: HeroLine, data: JsonNode): Boolean {
        val original = data.at("/clarification/original")
        if (!original.isObject || original.path("seat").textValue() != line.seat) return false
        if (original.path("kind").textValue() != MoveKind.FREE.name) return false
        val words = original.path("words").textValue() ?: return false
        return addressedHero(group, line.copy(words = words)) != null
    }

    private fun unavailable(group: Company): Narration {
        val reason = if (group.worldTerms?.locale == "EN") {
            "The GM could not reply without deciding for a player. The move was not played. You can try again or pass the phone."
        } else {
            "Ведущий не смог ответить, не решая за игрока. Ход не сыгран. Можно попробовать ещё раз или передать телефон."
        }
        return Narration(NarrationKind.ANSWER, reason, "")
    }

    fun addressedHero(group: Company, line: HeroLine): TrialHero? {
        if (line.kind != MoveKind.FREE || group.heroes.size < 2) return null
        val words = SceneResidents.normalizeName(line.words)
        val quoted = CompanionQuotation.containsMarks(words)
        val speech = if (quoted) CompanionQuotation.parse(words)?.speech ?: return null else words
        return recipient(group, speech, quoted)?.takeUnless { it.seat == line.seat }
    }

    /**
     * PLAY may contain both a request and an independent attempt. A mere mention is insufficient.
     * A full stop can separate a dictated answer to a clarification from the rest of the move.
     * A standalone quotation is eligible only in clarification context; an introduced embedded quote
     * requires normal whole-move intent classification. Restore also uses this structural
     * flag; [CompanionIntent] and the caller retain authority over whether an independent action is pending.
     * Recheck against the immutable party on restore, never against residents encountered later.
     */
    fun actionRecipient(group: Company, line: HeroLine, clarification: Boolean): TrialHero? {
        val target = addressedHero(group, line) ?: return null
        val words = SceneResidents.normalizeName(line.words)
        val speech = if (CompanionQuotation.containsMarks(words)) {
            val quote = CompanionQuotation.parse(words) ?: return null
            if (!clarification && quote.standalone) return null
            quote.speech
        } else {
            words
        }
        val name = Regex.escape(SceneResidents.normalizeName(target.character))
        val pause = if (clarification) "[,!?:…—–.]" else "[,!?:…—–]"
        if (!Regex("(?:^|[.!?…]\\s+)$name\\s*$pause\\s*\\S", RegexOption.IGNORE_CASE).containsMatchIn(speech)) return null
        if (otherHeroCalled(group, target, line)) return null
        return target
    }

    /** Use the current cast before commit. Ambiguity cannot become a new seat assignment. */
    fun actionSeat(game: CampaignSessionV2, line: HeroLine, clarification: Boolean): String? {
        val story = game.base.story
        val target = actionRecipient(story.group, line, clarification) ?: return null
        return target.seat.takeUnless { residentCalled(game, target, line) }
    }

    private fun otherHeroCalled(group: Company, target: TrialHero, line: HeroLine): Boolean {
        val words = SceneResidents.normalizeName(line.words)
        val outside = if (CompanionQuotation.containsMarks(words)) CompanionQuotation.parse(words)?.outside ?: return true else words
        return group.heroes.any { it != target && addresses(outside, it.character, quoted = true) }
    }

    private fun residentCalled(game: CampaignSessionV2, target: TrialHero, line: HeroLine) =
        game.residents.keys().any { nameConflict(game.residents.person(it, game.base.story.world), target, line) }

    private fun recipient(group: Company, speech: String, quoted: Boolean): TrialHero? =
        group.heroes.singleOrNull { addresses(speech, it.character, quoted) }

    private fun nameConflict(person: String, recipient: TrialHero, line: HeroLine): Boolean {
        val words = SceneResidents.normalizeName(line.words)
        val quoted = CompanionQuotation.containsMarks(words)
        val quote = if (quoted) CompanionQuotation.parse(words) ?: return true else null
        val speech = quote?.speech ?: words
        if (same(person, recipient.character) || addresses(speech, person, quoted)) return true
        return addresses(quote?.outside ?: words, person, quoted = true)
    }

    /** Shared punctuation boundary. Resident speech requires an explicit pause after the name. */
    internal fun addresses(speech: String, character: String, quoted: Boolean): Boolean {
        val name = Regex.escape(SceneResidents.normalizeName(character))
        // With no pause after the name an English auxiliary usually makes the name the subject.
        if (Regex("""^$name\s+(?:is|was|has|does)\b""", RegexOption.IGNORE_CASE).containsMatchIn(speech)) return false
        val boundary = if (quoted) """\s*[,!?:…—–]\s*""" else """(?:\s*[,!?:…—–]\s*|\.\s+|\s+)"""
        val initial = """^$name$boundary\S"""
        if (Regex(initial, RegexOption.IGNORE_CASE).containsMatchIn(speech)) return true
        val vocative = Regex("""(?:,\s*|[.!?…]\s+)$name\s*(?:[,!?:…—–]|$)""", RegexOption.IGNORE_CASE)
        if (quoted) return vocative.containsMatchIn(speech)
        return Regex("""[.!?…]\s+$name\s*[,!?:…—–]\s*\S""", RegexOption.IGNORE_CASE).containsMatchIn(speech)
    }

    private fun same(left: String, right: String) =
        SceneResidents.normalizeName(left).equals(SceneResidents.normalizeName(right), ignoreCase = true)
}
