package ai.aetherion.server

import java.text.Normalizer

@JvmRecord
internal data class RelatedOutcome(val position: Int, val reply: String, val development: String)

/** Accounts stay independent of optional excerpt advice; only reading GM excerpts may invoke the planner. */
internal class HistorySelection(
    selectExcerpts: () -> List<IndexedValue<Exchange>> = { emptyList() },
    val chain: List<RelatedOutcome> = emptyList(),
) {
    val excerpts: List<IndexedValue<Exchange>> by lazy(selectExcerpts)
}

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
        planner: PortfolioPlanner = AdvisoryPortfolio,
    ): HistorySelection {
        val required = when (line.kind) {
            MoveKind.QUESTION -> 1
            MoveKind.FREE -> SHARED_TERMS
            else -> return HistorySelection()
        }
        val query = words(line.words).toSet()
        if (query.size < required) return HistorySelection()
        val hits = older.mapNotNull { match(it, query) }
        val outcomes = if (query.size < SHARED_TERMS) {
            emptyList()
        } else {
            related(hits + recent.mapNotNull { match(it, query) }, older.size + recent.size)
        }
        return HistorySelection({ supplement(hits, older.size, fixed, required, planner) }, outcomes)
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
        return related.map {
            val outcome = it.record.value.gm
            RelatedOutcome(it.record.index + 1, outcome.reply, outcome.development)
        }
    }

    private fun supplement(
        hits: List<Match>,
        size: Int,
        fixed: List<IndexedValue<Exchange>>,
        required: Int,
        planner: PortfolioPlanner,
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
        return excerpts(ranked, capacity, planner)
    }

    private fun meaningful(terms: Set<String>, counts: Map<String, Int>, limit: Int) =
        terms.size >= SHARED_TERMS || terms.any { it.length >= SINGLE_WORD && counts.getValue(it) <= limit }

    /** A terse follow-up should not be crowded out by two long descriptions of an earlier plan. */
    private fun excerpts(ranked: List<Match>, capacity: Int, planner: PortfolioPlanner): List<IndexedValue<Exchange>> {
        if (ranked.size <= capacity || capacity < MAX_EXCERPTS) return ranked.take(capacity).map { it.record }
        val best = ranked.first()
        val update = ranked.asSequence()
            .filter { it.record.index > best.record.index && it.terms.intersect(best.terms).size >= SHARED_TERMS }
            .maxByOrNull { it.record.index }
        if (update != null) return listOf(best.record, update.record)
        val tied = ranked.drop(1).takeWhile { it.terms.size == ranked[1].terms.size }.map { it.record }
        return PublicHistoryPortfolio(planner).select(best.record, tied)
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

/** Caller-owned anchor policy around the shared advisory planner; it cannot alter chronology or account review. */
private class PublicHistoryPortfolio(private val planner: PortfolioPlanner) {
    /**
     * Break only the second excerpt's relevance tie across public source seats. The strongest excerpt
     * and any later matching correction outrank diversity. [PortfolioPlanner] receives numeric aliases;
     * this caller additionally rejects advice that drops the anchor, even if coverage improves.
     */
    fun select(best: IndexedValue<Exchange>, tied: List<IndexedValue<Exchange>>): List<IndexedValue<Exchange>> {
        val fallback = listOf(best, tied.first())
        val seat = best.value.hero.seat
        if (!planner.enabled || fallback[1].value.hero.seat != seat) return fallback
        if (tied.none { it.value.hero.seat != seat }) return fallback
        val candidates = listOf(best) + tied
        val proposed = planner.select(
            PlanningScope.HISTORY,
            candidates,
            fallback.size,
            fallback.size,
            { it.value.hero.seat },
            { it.value.hero.seat },
            { it.index.toString() },
            fallback,
        )
        if (proposed == fallback) return fallback
        val pinned = proposed.size == fallback.size && proposed.first() == best
        val coverage = proposed.map { it.value.hero.seat }.distinct().size
        if (pinned && coverage > fallback.map { it.value.hero.seat }.distinct().size) return proposed
        System.getLogger(PublicHistoryLookup::class.java.name).log(
            System.Logger.Level.WARNING,
            "component=optimizer scope=HISTORY reason=PINNED_EVIDENCE_REJECTED candidates=${candidates.size} selected=${proposed.size}",
        )
        return fallback
    }
}
