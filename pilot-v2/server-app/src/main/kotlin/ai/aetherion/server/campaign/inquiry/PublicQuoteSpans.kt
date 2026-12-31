package ai.aetherion.server

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteKind
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Composes only already validated WORDS quotations from consecutive public chronology rows.
 * Positions establish order; request-local handles establish identity. Neither prose nor recall
 * can join moves, and an ineligible row breaks the bounded window rather than disappearing from it.
 * [PublicSceneQuotes] retains this exact offered map to reject invented or stale span handles.
 */
internal object PublicQuoteSpans {
    /** Clears stale output even outside QUESTION; each complete attributed answer must fit one public line. */
    fun offer(data: ObjectNode, quotes: Map<PublicQuoteKey, String>): Map<PublicQuoteSpanKey, String> {
        data.remove("quoteSpans")
        if (data.at("/current/kind").asText() != "QUESTION") return emptyMap()
        val prefix = if (data.at("/group/worldTerms/locale").asText() == "EN") {
            "Hero declarations in order: "
        } else {
            "Заявки героев по порядку: "
        }
        val spans = collect(data.path("publicChronology"), quotes, prefix)
        if (spans.isNotEmpty()) {
            data.set<JsonNode>("quoteSpans", trialJson.valueToTree(spans.keys.map { it.encode() }))
        }
        return spans
    }

    /** Sliding windows retain invalid-row boundaries and never sort request handles as chronology. */
    private fun collect(rows: JsonNode, quotes: Map<PublicQuoteKey, String>, prefix: String): Map<PublicQuoteSpanKey, String> {
        val spans = linkedMapOf<PublicQuoteSpanKey, String>()
        val window = ArrayDeque<SpanMove>()
        for (row in rows) {
            window.accept(SpanMove.read(row, quotes))
            appendWindow(window, prefix, spans)
            if (spans.size == PublicQuoteSpanKey.MAX_OPTIONS) break
        }
        return spans
    }

    private fun ArrayDeque<SpanMove>.accept(move: SpanMove?) {
        if (move == null) {
            clear()
            return
        }
        if (isNotEmpty() && move.position <= last().position) clear()
        addLast(move)
        if (size > PublicQuoteSpanKey.MAX_MOVES) removeFirst()
    }

    /** Each offered key captures its exact trusted text; oversize answers cannot be partially published. */
    private fun appendWindow(window: ArrayDeque<SpanMove>, prefix: String, spans: MutableMap<PublicQuoteSpanKey, String>) {
        for (size in PublicQuoteSpanKey.MIN_MOVES..window.size) {
            val moves = window.takeLast(size)
            val text = prefix + moves.joinToString(" ") { it.words }
            if (text.isPublicLine()) {
                spans[PublicQuoteSpanKey(moves.first().key.index, moves.last().key.index)] = text
            }
            if (spans.size == PublicQuoteSpanKey.MAX_OPTIONS) break
        }
    }
}

/** An attributed WORDS entry already admitted by QuoteMenu, with a positive original append position. */
private data class SpanMove(val position: Int, val key: PublicQuoteKey, val words: String) {
    companion object {
        fun read(row: JsonNode, quotes: Map<PublicQuoteKey, String>): SpanMove? {
            if (row.path("hero").path("kind").asText() != "FREE" || row.path("gm").path("kind").asText() != "SCENE") return null
            val position = row.path("position").takeIf { it.isInt && it.intValue() > 0 }?.intValue() ?: return null
            val key = row.path("wordsKey").textValue()?.let(PublicQuoteKey::parse) ?: return null
            if (key.kind != PublicQuoteKind.WORDS) return null
            return SpanMove(position, key, quotes[key] ?: return null)
        }
    }
}
