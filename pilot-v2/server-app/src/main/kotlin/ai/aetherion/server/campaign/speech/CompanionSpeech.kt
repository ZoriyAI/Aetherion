package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** Explicit direct speech is a declaration by the speaker. The addressee retains their turn. */
internal object CompanionSpeech {
    private val quotes = mapOf('«' to '»', '“' to '”', '"' to '"')
    private val marks = quotes.keys + quotes.values

    fun record(state: CampaignSessionV2, line: HeroLine, director: StoryPort): CampaignSessionV2? {
        val story = state.base.story
        val recipient = addressedHero(story.group, line) ?: return null
        if (state.residents.keys().any { nameConflict(state.residents.person(it, story.world), recipient, line) }) return null
        if (line.words.none { it in marks } && !dictatedRequest(line, recipient, director)) return null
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

    // A mixed request can include an independent action. Never discard it or assume the other hero agreed.
    fun clarify(group: Company, line: HeroLine): Narration? {
        if (addressedHero(group, line) == null) return null
        val question = if (group.worldTerms?.locale == "EN") {
            "Other players decide for themselves. What does your hero do first?"
        } else {
            "Другие игроки решают за себя. Что ваш герой делает первым?"
        }
        return Narration(NarrationKind.ASK, question, "")
    }

    fun addressedHero(group: Company, line: HeroLine): TrialHero? {
        if (line.kind != MoveKind.FREE || group.heroes.size < 2) return null
        val words = SceneResidents.normalizeName(line.words)
        val quoted = words.any { it in marks }
        val speech = if (quoted) singleQuotation(words) ?: return null else words
        return recipient(group, speech, quoted)?.takeUnless { it.seat == line.seat }
    }

    private fun recipient(group: Company, speech: String, quoted: Boolean): TrialHero? =
        group.heroes.singleOrNull { addresses(speech, it.character, quoted) }

    private fun nameConflict(person: String, recipient: TrialHero, line: HeroLine): Boolean {
        val words = SceneResidents.normalizeName(line.words)
        val quoted = words.any { it in marks }
        val speech = if (quoted) singleQuotation(words) ?: return true else words
        return same(person, recipient.character) || addresses(speech, person, quoted)
    }

    private fun addresses(speech: String, character: String, quoted: Boolean): Boolean {
        val name = Regex.escape(SceneResidents.normalizeName(character))
        // With no pause after the name an English auxiliary usually makes the name the subject.
        if (Regex("""^$name\s+(?:is|was|has|does)\b""", RegexOption.IGNORE_CASE).containsMatchIn(speech)) return false
        val boundary = if (quoted) """\s*[,!?:…—–]\s*""" else """(?:\s*[,!?:…—–]\s*|\.\s+|\s+)"""
        val initial = """^$name$boundary\S"""
        if (Regex(initial, RegexOption.IGNORE_CASE).containsMatchIn(speech)) return true
        val vocative = Regex("""(?:,\s*|[.!?…]\s+)$name\s*(?:[,!?:…—–]|$)""", RegexOption.IGNORE_CASE)
        return quoted && vocative.containsMatchIn(speech)
    }

    private fun singleQuotation(words: String): String? {
        if (words.length < 3 || quotes[words.first()] != words.last()) return null
        return words.substring(1, words.lastIndex).trim().takeIf { text -> text.none { it in marks } }
    }

    private fun dictatedRequest(line: HeroLine, target: TrialHero, director: StoryPort): Boolean {
        val data = mapOf("current" to line.words, "companion" to target.character, "scopeOnly" to true)
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(data))
        return modelOutput {
            require(raw.length in 2..128)
            val answer = trialJson.readTree(raw)
            require(answer.isObject && answer.size() == 1)
            val scope = answer.path("scope").textValue()
            require(scope == "WORDS" || scope == "PLAY")
            scope == "WORDS"
        }
    }

    private fun same(left: String, right: String) =
        SceneResidents.normalizeName(left).equals(SceneResidents.normalizeName(right), ignoreCase = true)
}
