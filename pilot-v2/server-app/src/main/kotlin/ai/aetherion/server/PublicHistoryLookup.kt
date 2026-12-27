package ai.aetherion.server

import java.text.Normalizer

/** Operates only on the GM's public chronology, after privacy filtering and before the six recent exchanges. */
internal object PublicHistoryLookup {
    private val token = Regex("""[\p{L}\p{M}\p{N}]+""")
    private const val MIN_WORD = 4
    private const val SINGLE_WORD = 6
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
        if (line.kind != MoveKind.QUESTION || capacity <= 0 || older.isEmpty()) return emptyList()
        val query = words(line.words).toSet()
        if (query.isEmpty()) return emptyList()
        val hits = older.mapNotNull { match(it, query) }
        val counts = hits.flatMap { it.terms }.groupingBy { it }.eachCount()
        val limit = maxOf(1, older.size / COMMON_DIVISOR)
        val rare = counts.filterValues { it <= limit }.keys
        val reserved = fixed.map { it.index }.toSet()
        return hits.filterNot { it.record.index in reserved }
            .map { it.copy(terms = it.terms.intersect(rare)) }
            .filter { it.terms.size >= 2 || it.terms.any { word -> word.length >= SINGLE_WORD } }
            .sortedWith(compareByDescending<Match> { it.terms.size }.thenByDescending { it.record.index })
            .take(capacity)
            .map { it.record }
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
