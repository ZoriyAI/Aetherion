package ai.aetherion.domain

/**
 * The endpoints identify two WORDS handles in a single public menu. They are not event numbers.
 * Only the server's offered span establishes order, membership and availability of intermediate moves.
 */
data class PublicQuoteSpanKey(val first: Int, val last: Int) {
    init {
        require(first != last && first in 1..PublicQuoteKey.MAX_INDEX && last in 1..PublicQuoteKey.MAX_INDEX)
    }

    fun encode(): String = "$PREFIX${first}_$last"

    /** The same ordered endpoints can identify a declaration and a later observation. */
    fun observation() = "$OBSERVATION${first}_$last"

    companion object {
        private const val OBSERVATION = "OBS_"

        fun isObservation(raw: String) = raw.startsWith(OBSERVATION)

        fun parseObservation(raw: String): PublicQuoteSpanKey? =
            if (isObservation(raw)) parse(PREFIX + raw.removePrefix(OBSERVATION)) else null

        const val MIN_MOVES = 2
        const val MAX_MOVES = 4
        const val MAX_OPTIONS = 15
        private const val PREFIX = "SPAN_"

        fun isReserved(raw: String): Boolean = raw.startsWith(PREFIX)

        /** Share canonical index validation with single quotations. Reject rather than normalize aliases. */
        fun parse(raw: String): PublicQuoteSpanKey? {
            if (!isReserved(raw) || raw.length !in 8..10) return null
            val endpoints = raw.substring(PREFIX.length).split('_', limit = 2)
            if (endpoints.size != 2) return null
            val first = PublicQuoteKey.parse("WORDS_${endpoints.first()}")?.index ?: return null
            val last = PublicQuoteKey.parse("WORDS_${endpoints.last()}")?.index ?: return null
            return if (first == last) null else PublicQuoteSpanKey(first, last)
        }
    }
}
