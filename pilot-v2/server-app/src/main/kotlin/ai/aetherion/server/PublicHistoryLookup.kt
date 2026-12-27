package ai.aetherion.server

import java.text.Normalizer

/** Operates only on the GM's public chronology, after privacy filtering and before the six recent exchanges. */
internal object PublicHistoryLookup {
    private val token = Regex("""[\p{L}\p{M}\p{N}]+""")
    private const val MIN_WORD = 4
    private const val SINGLE_WORD = 6
    private const val SHARED_TERMS = 2
    private const val MAX_EXCERPTS = 2
    private const val MAX_EVIDENCE = 16
    private const val COMMON_DIVISOR = 3

    private data class Match(val record: IndexedValue<Exchange>, val terms: Set<String>)

    fun supplement(
        line: HeroLine,
        older: List<IndexedValue<Exchange>>,
        fixed: List<IndexedValue<Exchange>>,
    ): List<IndexedValue<Exchange>> {
        val capacity = minOf(MAX_EXCERPTS, MAX_EVIDENCE - fixed.size)
        if (capacity <= 0 || older.isEmpty()) return emptyList()
        val required = when (line.kind) {
            MoveKind.QUESTION -> 1
            MoveKind.FREE -> SHARED_TERMS
            else -> return emptyList()
        }
        val query = words(line.words).toSet()
        if (query.size < required) return emptyList()
        val hits = older.mapNotNull { match(it, query) }
        val counts = hits.flatMap { it.terms }.groupingBy { it }.eachCount()
        val limit = maxOf(1, older.size / COMMON_DIVISOR)
        // A proposal and its correction can account for half of a short history.
        val pairLimit = maxOf(limit, minOf(SHARED_TERMS, older.size / 2))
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
        val hits = words("${hero.words} ${gm.reply} ${gm.development}").filter { it in query }.toSet()
        return if (hits.isEmpty()) null else Match(record, hits)
    }

    private fun words(text: String): Sequence<String> {
        val normalized = Normalizer.normalize(text, Normalizer.Form.NFC).lowercase().replace('ё', 'е')
        return token.findAll(normalized).map { it.value }.filter { it.length >= MIN_WORD }
    }
}
