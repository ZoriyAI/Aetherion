package ai.aetherion.server

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteKind
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import java.text.BreakIterator
import java.util.Locale

/** Freeze only contiguous public outcomes before the prompt is sent. Handles never establish chronology. */
internal class PublicOutcomeEvidence(data: JsonNode, quotes: Map<PublicQuoteKey, String>, offered: Set<PublicQuoteSpanKey>) {
    private val windows = mutableMapOf<Int, List<SpanMove>>()
    private val outcomes = mutableMapOf<Int, List<Excerpt>>()

    private data class Excerpt(val field: String, val text: String)

    init {
        if (offered.isNotEmpty()) {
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
                    if (PublicQuoteSpanKey(first, last) in offered) windows[first] = moves.drop(slot)
                }
            }
        }
    }

    /** Preserve complete quotations and their original order, including later corrections. */
    fun answer(first: Int, words: String, english: Boolean, select: (Map<String, String>) -> List<String>): PublicQuote {
        val lines = windows.getValue(first).flatMapIndexed { index, move ->
            outcomes.getValue(move.key.index).map { it.copy(field = "${index + 1}.${it.field}") }
        }
        if (lines.size !in 1..48) return narrow(english)
        val reports = lines.mapIndexed { i, text -> "E${i + 1}" to text }.toMap()
        val keys = select(reports.mapValues { (_, item) -> "[${item.field}] ${item.text}" })
        require(keys.size <= 5 && keys.distinct().size == keys.size && reports.keys.containsAll(keys))
        return render(words, english, reports.filterKeys { it in keys }.values.map { it.text })
    }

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
            val node = trialJson.readerFor(JsonNode::class.java)
                .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .readValue<JsonNode>(raw)
            require(node.isObject && node.size() == 1 && node.path("evidence").isArray)
            return node.path("evidence").map { requireNotNull(it.textValue()) }
        }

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
