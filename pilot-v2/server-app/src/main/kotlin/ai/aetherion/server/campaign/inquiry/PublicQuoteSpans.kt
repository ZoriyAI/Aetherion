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
    fun offer(data: ObjectNode, quotes: Map<PublicQuoteKey, String>): Map<PublicQuoteSpanKey, PublicSpanText> {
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
    private fun collect(rows: JsonNode, quotes: Map<PublicQuoteKey, String>, prefix: String): Map<PublicQuoteSpanKey, PublicSpanText> {
        val spans = linkedMapOf<PublicQuoteSpanKey, PublicSpanText>()
        for ((slot, window) in windows(rows, quotes)) {
            appendWindow(window, prefix, spans, slot + 1)
            if (spans.size == PublicQuoteSpanKey.MAX_OPTIONS) break
        }
        return spans
    }

    /** A discontinuity ends both kinds of evidence. Only the last visible context is retained. */
    fun windows(rows: JsonNode, quotes: Map<PublicQuoteKey, String>): Sequence<IndexedValue<List<SpanMove>>> = sequence {
        val window = ArrayDeque<SpanMove>()
        for ((slot, row) in rows.withIndex()) {
            val move = SpanMove.read(row, quotes)
            if (move == null || (window.isNotEmpty() && move.position <= window.last().position)) window.clear()
            if (move == null) continue
            window.addLast(move)
            if (window.size > CampaignContinuity.RECENT_LIMIT) window.removeFirst()
            if (window.size >= PublicQuoteSpanKey.MIN_MOVES) yield(IndexedValue(slot, window.toList()))
        }
    }

    /** Each offered key captures its exact trusted text; oversize answers cannot be partially published. */
    private fun appendWindow(window: List<SpanMove>, prefix: String, spans: MutableMap<PublicQuoteSpanKey, PublicSpanText>, end: Int) {
        for (size in PublicQuoteSpanKey.MIN_MOVES..minOf(window.size, PublicQuoteSpanKey.MAX_MOVES)) {
            val moves = window.takeLast(size)
            val text = prefix + moves.joinToString(" ") { it.words }
            if (text.isPublicLine()) {
                spans[PublicQuoteSpanKey(moves.first().key.index, moves.last().key.index)] = PublicSpanText(text, size, end)
            }
            if (spans.size == PublicQuoteSpanKey.MAX_OPTIONS) break
        }
    }
}

/** An attributed WORDS entry already admitted by QuoteMenu, with a positive original append position. */
internal data class SpanMove(val position: Int, val key: PublicQuoteKey, val words: String) {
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

/** Only the selector sees row coordinates. The public answer keeps the original attributed words. */
internal data class PublicSpanText(val text: String, val count: Int, val end: Int) {
    fun selection() = "[count=$count; rows=${end - count + 1}..$end] $text"
}
