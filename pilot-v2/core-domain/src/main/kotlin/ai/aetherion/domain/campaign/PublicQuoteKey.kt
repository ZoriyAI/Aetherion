package ai.aetherion.domain

/** Public history projection selected by a protocol key, never an instruction to invent an answer. */
enum class PublicQuoteKind {
    WORDS,
    REPLY,
    RECAP,
}

/**
 * Owns the canonical public quotation protocol shared by the server and AI schema.
 * [index] is a one-based position in the current visible quote menu, not a revision or persistent identity.
 * [parse] rejects malformed input; callers decide whether an unavailable quotation is a recoverable refusal.
 */
data class PublicQuoteKey(val kind: PublicQuoteKind, val index: Int) {
    init {
        require(index in 1..MAX_INDEX) { "Public quotation index is outside the protocol range" }
    }

    /** Encodes the original case-sensitive `WORDS_n`, `REPLY_n` or `RECAP_n` wire format. */
    fun encode(): String = "${kind.name}_$index"

    companion object {
        /** Largest position representable by the existing public quotation protocol. */
        const val MAX_INDEX = 99

        /** Decodes only canonical ASCII indices, without trimming or accepting leading zeroes. */
        fun parse(raw: String): PublicQuoteKey? {
            val kind = PublicQuoteKind.entries.firstOrNull { raw.startsWith("${it.name}_") } ?: return null
            val digits = raw.substring(kind.name.length + 1)
            if (digits.length !in 1..2 || digits.first() !in '1'..'9' || digits.any { it !in '0'..'9' }) return null
            return PublicQuoteKey(kind, digits.toInt())
        }

        /** Recognizes reserved prefixes even when [parse] rejects their malformed index. */
        fun isReserved(raw: String): Boolean = PublicQuoteKind.entries.any { raw.startsWith("${it.name}_") }
    }
}
