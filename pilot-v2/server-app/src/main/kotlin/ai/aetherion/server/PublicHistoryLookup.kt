package ai.aetherion.server

import java.text.Normalizer

@JvmRecord
internal data class RelatedOutcome(val position: Int, val reply: String, val development: String)

internal data class HistorySelection(
    val excerpts: List<IndexedValue<Exchange>> = emptyList(),
    val outcomes: List<RelatedOutcome> = emptyList(),
)

/** Receives only the public chronology. Old excerpts and topical replies share the same scan. */
internal object PublicHistoryLookup {
    private val token = Regex("""[\p{L}\p{M}\p{N}]+""")
    private const val MIN_WORD = 4
    private const val SINGLE_WORD = 6
    private const val SHARED_TERMS = 2
    private const val MAX_EXCERPTS = 2
    private const val MAX_EVIDENCE = 16
    private const val COMMON_DIVISOR = 3

    private const val MAX_OUTCOMES = 3

    private data class Match(val record: IndexedValue<Exchange>, val terms: Set<String>, val outcomeTerms: Set<String>)

    fun select(
        line: HeroLine,
        older: List<IndexedValue<Exchange>>,
        fixed: List<IndexedValue<Exchange>>,
        recent: List<IndexedValue<Exchange>>,
    ): HistorySelection {
        val required = when (line.kind) {
            MoveKind.QUESTION -> 1
            MoveKind.FREE -> SHARED_TERMS
            else -> return HistorySelection()
        }
        val query = words(line.words).toSet()
        if (query.size < required) return HistorySelection()
        val hits = older.mapNotNull { match(it, query) }
        val excerpts = supplement(hits, older.size, fixed, required)
        val outcomes = if (query.size < SHARED_TERMS) {
            emptyList()
        } else {
            related(hits + recent.mapNotNull { match(it, query) }, older.size + recent.size)
        }
        return HistorySelection(excerpts, outcomes)
    }

    /** Keep the wording of related accounts. Their order alone cannot settle a contradiction. */
    private fun related(hits: List<Match>, size: Int): List<RelatedOutcome> {
        val counts = hits.flatMap { it.outcomeTerms }.groupingBy { it }.eachCount()
        val limit = maxOf(MAX_OUTCOMES, size / COMMON_DIVISOR)
        val repeated = counts.filterValues { it in SHARED_TERMS..limit }.keys
        val chain = hits.map { it.copy(terms = it.outcomeTerms.intersect(repeated)) }.filter { it.terms.size >= SHARED_TERMS }
        val anchor = chain.lastOrNull() ?: return emptyList()
        val related = chain.filter { it.terms.intersect(anchor.terms).size >= SHARED_TERMS }
        if (related.size < SHARED_TERMS) return emptyList()
        return related.takeLast(MAX_OUTCOMES).map {
            val outcome = it.record.value.gm
            RelatedOutcome(it.record.index + 1, outcome.reply, outcome.development)
        }
    }

    private fun supplement(
        hits: List<Match>,
        size: Int,
        fixed: List<IndexedValue<Exchange>>,
        required: Int,
    ): List<IndexedValue<Exchange>> {
        val capacity = minOf(MAX_EXCERPTS, MAX_EVIDENCE - fixed.size)
        if (capacity <= 0 || hits.isEmpty()) return emptyList()
        val counts = hits.flatMap { it.terms }.groupingBy { it }.eachCount()
        val limit = maxOf(1, size / COMMON_DIVISOR)
        // A proposal and its correction can account for half of a short history.
        val pairLimit = maxOf(limit, minOf(SHARED_TERMS, size / 2))
        val rare = counts.filterValues { it <= pairLimit }.keys
        val reserved = fixed.map { it.index }.toSet()
        val ranked = hits.filterNot { it.record.index in reserved }
            .map { it.copy(terms = it.terms.intersect(rare)) }
            .filter { it.terms.size >= required && meaningful(it.terms, counts, limit) }
            .sortedWith(compareByDescending<Match> { it.terms.size }.thenByDescending { it.record.index })
        return excerpts(ranked, capacity)
    }

    private fun meaningful(terms: Set<String>, counts: Map<String, Int>, limit: Int) =
        terms.size >= SHARED_TERMS || terms.any { it.length >= SINGLE_WORD && counts.getValue(it) <= limit }

    /** A terse follow-up should not be crowded out by two long descriptions of an earlier plan. */
    private fun excerpts(ranked: List<Match>, capacity: Int): List<IndexedValue<Exchange>> {
        if (ranked.size <= capacity || capacity < MAX_EXCERPTS) return ranked.take(capacity).map { it.record }
        val best = ranked.first()
        val update = ranked.asSequence()
            .filter { it.record.index > best.record.index && it.terms.intersect(best.terms).size >= SHARED_TERMS }
            .maxByOrNull { it.record.index }
        return listOf(best.record, (update ?: ranked[1]).record)
    }

    private fun match(record: IndexedValue<Exchange>, query: Set<String>): Match? {
        val (hero, gm) = record.value
        val outcome = words("${gm.reply} ${gm.development}").filter { it in query }.toSet()
        val hits = outcome + words(hero.words).filter { it in query }
        return if (hits.isEmpty()) null else Match(record, hits, outcome)
    }

    private fun words(text: String): Sequence<String> {
        val normalized = Normalizer.normalize(text, Normalizer.Form.NFC).lowercase().replace('ё', 'е')
        return token.findAll(normalized).map { it.value }.filter { it.length >= MIN_WORD }
    }
}
