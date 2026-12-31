package ai.aetherion.server

/** A single balanced quotation, retaining whether the speaker declared anything outside it. */
internal data class CompanionQuote(val speech: String, val outside: String, val standalone: Boolean)

/**
 * Structural admission for [CompanionSpeech], shared by live routing and saved-address validation.
 * Embedded words require a present first-person speech introduction, not reading or reported speech.
 * This identifies an explicit address only; [CompanionIntent] still classifies the entire declaration.
 * Multiple, nested and mismatched quotations remain unresolved instead of selecting one arbitrarily.
 */
internal object CompanionQuotation {
    private val pairs = mapOf('«' to '»', '“' to '”', '"' to '"')
    private val marks = pairs.keys + pairs.values
    private val introduction = Regex(
        """(?:^|[.!?…]\s+)(?:(?:я\s+)?(?:говорю|спрашиваю|шепчу|кричу|обращаюсь)""" +
            """(?:\s+[\p{L}\p{N}_-]+)*|I\s+(?:[\p{L}]+ly\s+)*""" +
            """(?:say|ask|whisper|call|shout|tell|speak)(?:\s+[\p{L}\p{N}_-]+)*)\s*:\s*$""",
        RegexOption.IGNORE_CASE,
    )

    fun containsMarks(words: String): Boolean = words.any { it in marks }

    /** The caller supplies normalized text; no quote is accepted by deleting or repairing delimiters. */
    fun parse(words: String): CompanionQuote? {
        val positions = words.indices.filter { words[it] in marks }
        if (positions.size != 2) return null
        val first = positions.first()
        val last = positions.last()
        if (pairs[words[first]] != words[last]) return null
        val speech = words.substring(first + 1, last).trim().takeIf { it.isNotEmpty() } ?: return null
        val standalone = first == 0 && last == words.lastIndex
        if (!standalone && !introduction.containsMatchIn(words.take(first))) return null
        val outside = (words.take(first) + ". " + words.substring(last + 1)).trim()
        return CompanionQuote(speech, outside, standalone)
    }
}
