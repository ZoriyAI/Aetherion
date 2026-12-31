package ai.aetherion.server

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteKind
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import java.text.BreakIterator
import java.util.Locale

/** Freeze contiguous public outcomes and QuoteMenu-validated authors before selection; handles never establish chronology. */
internal class PublicOutcomeEvidence(
    data: JsonNode,
    quotes: Map<PublicQuoteKey, String>,
    offered: Set<PublicQuoteSpanKey>,
    spans: Set<PublicQuoteSpanKey>,
    authors: Map<PublicQuoteKey, String>,
) {
    private val authors = authors.toMap()
    private val windows = mutableMapOf<Int, List<SpanMove>>()
    private val sequences = mutableMapOf<PublicQuoteSpanKey, List<SpanMove>>()
    private val outcomes = mutableMapOf<Int, List<Excerpt>>()

    /** The model classifies the question and selects handles; only this owner can compose trusted text. */
    enum class Scope { DECLARATIONS, RESULTS, BOTH }

    /** Request-local selections stay untrusted until [selected] validates this frozen menu. */
    data class Selection(val scope: Scope, val evidence: List<String>)

    init {
        if (offered.isNotEmpty() || spans.isNotEmpty()) {
            val rows = data.path("publicChronology")
            for (row in rows) {
                val index = SpanMove.read(row, quotes)?.key?.index ?: continue
                val reply = quotes.getValue(PublicQuoteKey(PublicQuoteKind.REPLY, index))
                val change = row.at("/gm/development").textValue()?.takeIf { it.isPublicLine() }
                outcomes[index] = sentences(reply).map { Excerpt("reply", it) } +
                    change?.let { sentences(it).map { text -> Excerpt("development", text) } }.orEmpty()
            }
            for ((_, moves) in PublicQuoteSpans.windows(rows, quotes)) {
                val last = moves.last().key.index
                moves.dropLast(1).forEachIndexed { slot, move ->
                    val first = move.key.index
                    val key = PublicQuoteSpanKey(first, last)
                    if (key in offered) windows[first] = moves.drop(slot)
                    if (key in spans) sequences[key] = moves.drop(slot)
                }
            }
        }
    }

    /** Preserve complete quotations and their original order, including later corrections. */
    fun answer(first: Int, words: String, english: Boolean, select: (Map<String, String>) -> List<String>): PublicQuote {
        val reports = menu(windows.getValue(first)) ?: return narrow(english)
        val keys = select(describe(reports))
        return render(words, english, selected(reports, keys).map { it.text })
    }

    /** Exact span membership is independent of OBSERVATION's later-outcome window. No future row can enter this menu. */
    fun sequence(
        key: PublicQuoteSpanKey,
        original: PublicQuote,
        english: Boolean,
        compact: ((Map<String, String>) -> List<String>)?,
        select: (Map<String, String>) -> Selection,
    ): PublicQuote {
        val moves = sequences.getValue(key)
        val reports = menu(moves).orEmpty()
        val selection = select(describe(reports))
        val entries = selected(reports, selection.evidence)
        if (selection.scope == Scope.DECLARATIONS) {
            require(entries.isEmpty())
            return original
        }
        if (reports.isEmpty()) return narrow(english)
        if (selection.scope == Scope.BOTH) {
            return paired(moves, entries, english) ?: compactRecords(moves, entries, authors, english)
                ?: retryPairs(moves, reports, compact, english)
        }
        if (entries.isEmpty()) return unknown(english)
        val label = if (english) "GM records in order: " else "Записи ведущего по порядку: "
        val text = label + quoted(entries, english)
        return if (text.isPublicLine()) PublicQuote(text) else narrow(english)
    }

    /** At most one fresh selection over the same window when all paired quotations cannot fit. */
    private fun retryPairs(
        moves: List<SpanMove>,
        reports: Map<String, Excerpt>,
        compact: ((Map<String, String>) -> List<String>)?,
        english: Boolean,
    ): PublicQuote {
        val keys = compact?.invoke(describe(reports)) ?: return narrow(english)
        val entries = selected(reports, keys)
        if (entries.map { it.turn }.distinct().size != moves.size) return narrow(english)
        return paired(moves, entries, english) ?: compactRecords(moves, entries, authors, english) ?: narrow(english)
    }

    /** Never claim an attempted action succeeded. Pair the exact declaration with the record from that same turn. */
    private fun paired(moves: List<SpanMove>, entries: List<Excerpt>, english: Boolean): PublicQuote? {
        val groups = entries.groupBy { it.turn }
        val label = if (english) "Declaration → record: " else "Заявка → запись: "
        val text = label + moves.mapIndexed { index, move ->
            val outcome = groups[index + 1]?.let { quoted(it, english) } ?: if (english) "unconfirmed" else "нет подтверждения"
            "${move.words} → $outcome"
        }.joinToString(" ")
        return text.takeIf { it.isPublicLine() }?.let(::PublicQuote)
    }

    /** One sentence menu and validation path owns privacy, chronological order and exact-text selection for both inquiries. */
    private fun menu(moves: List<SpanMove>): Map<String, Excerpt>? {
        val lines = moves.flatMapIndexed { index, move ->
            outcomes.getValue(move.key.index).map { it.copy(turn = index + 1) }
        }
        return lines.takeIf { it.size in 1..48 }?.mapIndexed { i, text -> "E${i + 1}" to text }?.toMap()
    }

    private fun describe(reports: Map<String, Excerpt>) = reports.mapValues { (_, item) -> "[${item.turn}.${item.field}] ${item.text}" }

    private fun selected(reports: Map<String, Excerpt>, keys: List<String>): List<Excerpt> {
        require(keys.size <= 5 && keys.distinct().size == keys.size && reports.keys.containsAll(keys))
        return reports.filterKeys { it in keys }.values.toList()
    }

    private fun unknown(english: Boolean) = PublicQuote(
        if (english) "I could not confirm the result from the records." else "Не удалось подтвердить результат по записям.",
    )

    private fun render(words: String, english: Boolean, selected: Collection<String>): PublicQuote {
        if (selected.isEmpty()) {
            val note = if (english) "I could not confirm the result from the records." else "Не удалось подтвердить результат по записям."
            return PublicQuote("$words $note".takeIf { it.isPublicLine() } ?: note)
        }
        val records = selected.joinToString(" ") { if (english) "“$it”" else "«$it»" }
        val text = if (english) {
            "Declaration: $words GM records: $records Things may have changed since then."
        } else {
            "Заявка: $words Записи ведущего: $records Сейчас всё может быть иначе."
        }
        return if (text.isPublicLine()) PublicQuote(text) else narrow(english)
    }

    private fun narrow(english: Boolean) = PublicQuote(
        if (english) "Too much to quote in full. Which moment should I check?" else "Вся запись не помещается. Какой момент проверить?",
    )

    companion object {
        /** Reject duplicate JSON fields and trailing output even for providers without constrained decoding. */
        fun decode(raw: String): List<String> {
            require(raw.length in 2..512)
            val node = read(raw)
            require(node.isObject && node.size() == 1 && node.path("evidence").isArray)
            return node.path("evidence").map { requireNotNull(it.textValue()) }
        }

        /** A closed response forbids prose, duplicate fields, coercion and invalid scope/evidence combinations. */
        fun decodeSequence(raw: String): Selection {
            require(raw.length in 2..512)
            val node = read(raw)
            require(node.isObject && node.size() == 2 && node.path("evidence").isArray)
            val scope = Scope.valueOf(requireNotNull(node.path("scope").textValue()))
            val keys = node.path("evidence").map { requireNotNull(it.textValue()) }
            require(scope != Scope.DECLARATIONS || keys.isEmpty())
            return Selection(scope, keys)
        }

        private fun read(raw: String): JsonNode = trialJson.readerFor(JsonNode::class.java)
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .readValue(raw)

        private fun sentences(text: String): List<String> {
            val iterator = BreakIterator.getSentenceInstance(Locale.ROOT)
            iterator.setText(text)
            var start = iterator.first()
            return buildList {
                for (end in generateSequence { iterator.next().takeUnless { it == BreakIterator.DONE } }) {
                    add(text.substring(start, end).trim())
                    start = end
                }
            }
        }
    }
}

/** One complete public sentence frozen and ordered by [PublicOutcomeEvidence], never model-authored prose. */
private data class Excerpt(val field: String, val text: String, val turn: Int = 0)

/** Every renderer uses the same complete sentences without paraphrasing or truncation. */
private fun quoted(entries: List<Excerpt>, english: Boolean) = entries.joinToString(" ") {
    if (english) "“${it.text}”" else "«${it.text}»"
}

/**
 * Keep every selected complete record when declarations consume the line budget. All turns must be covered.
 * Attribution comes only from frozen [PublicSceneQuotes] author identities and does not assert causal success.
 */
private fun compactRecords(
    moves: List<SpanMove>,
    entries: List<Excerpt>,
    authors: Map<PublicQuoteKey, String>,
    english: Boolean,
): PublicQuote? {
    val groups = entries.groupBy { it.turn }
    if (groups.size != moves.size) return null
    val label = if (english) "After the heroes' declarations, the GM recorded: " else "После заявок героев ведущий записал: "
    val text = label + moves.mapIndexed { index, move ->
        "${authors.getValue(move.key)} → ${quoted(groups.getValue(index + 1), english)}"
    }.joinToString(" ")
    return text.takeIf { it.isPublicLine() }?.let(::PublicQuote)
}
