package ai.aetherion.ai

import java.text.Normalizer

/**
 * A single field of a rejected, unsaved draft. [damaged] contains literal tokens chosen by the server,
 * never regular expressions supplied by a model. Adjacent approved words are immutable even in prose.
 */
class OpeningSpellingText(private val original: String, private val damaged: Set<String>) {
    /** Every provider gets the same word boundaries. Preserve punctuation, order, count and healthy words. */
    fun accepts(proposal: String, locale: String?): Boolean {
        val replacements = words(proposal).toList()
        val letters = locale?.let(LocalSceneLanguage::alphabet)
        if (words(original).count() != replacements.size) return false
        var index = 0
        val result = word.replace(original) { token ->
            val change = replacements[index++]
            when {
                token.value !in damaged -> token.value
                letters == null -> change
                else -> correct(token.value, letters, change)
            }
        }
        return result == proposal
    }

    private fun correct(token: String, letters: String, change: String): String {
        val pattern = positionPattern(token, letters)
        return if (Regex(pattern).matches(change)) change else token
    }

    /** Local constrained decoding only emits a safe literal subset understood by the JSON grammar. */
    internal fun pattern(letters: String): String? {
        if (!literalText.matches(original)) return null
        val escaped = punctuation.replace(original) { "\\" + it.value }
        val pattern = word.replace(escaped) { token ->
            if (token.value in damaged) positionPattern(token.value, letters) else token.value
        }
        return if (pattern == escaped) null else "^$pattern$"
    }

    private fun positionPattern(token: String, letters: String): String {
        val alphabet = Regex("[$letters]")
        return letter.replace(token) { unit ->
            val base = Normalizer.normalize(unit.value, Normalizer.Form.NFC)
            if (alphabet.containsMatchIn(base)) base else "[$letters]"
        }
    }

    companion object {
        private val word = Regex("""[\p{L}\p{M}]+""")
        private val letter = Regex("""\p{L}\p{M}*""")
        private val nonLetters = Regex("""[^\p{L}]""")
        private val literalText = Regex("""[\p{L}\p{M}0-9 .,’'«»“”:…–—!?()-]+""")
        private val punctuation = Regex("""[.()?]""")

        /** Infer a locale only from an unambiguous premise when the table did not choose one. */
        fun premiseLocale(premise: String): String? {
            val letters = nonLetters.replace(premise, "")
            return listOf("RU", "EN").singleOrNull { Regex("[${LocalSceneLanguage.alphabet(it)}]+").matches(letters) }
        }

        /** Tokenize before normalization so numbers, including Roman numerals, never become word letters. */
        fun words(text: String): Sequence<String> = word.findAll(text).map { it.value }
    }
}
