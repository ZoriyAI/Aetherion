package ai.aetherion.server

/** Areas of advisory selection. Only this closed label and counts may appear in diagnostics. */
internal enum class PlanningScope { ARCHITECT, GM, CATALOG, NARRATION, RULE_LINKS, HISTORY, ARCHITECT_VOCABULARY, GM_CONTEXT }

/** Temporary dense numbers assigned in a single request. No game identifier crosses the optimizer boundary. */
internal data class PortfolioRow(val family: Int, val topic: Int, val identity: Int) {
    init {
        require(listOf(family, topic, identity).all { it in 0 until PortfolioProblem.MAX_ROWS })
    }
}

/**
 * A finite choice among admitted alternatives; no authority to create new ones. Optional [costs]
 * are nonnegative caller-owned units under [budget], checked independently of [PortfolioSolver].
 * Labels, counts and bounded costs alone may cross the process boundary.
 */
internal data class PortfolioProblem(
    val rows: List<PortfolioRow>,
    val limit: Int,
    val familyLimit: Int,
    val budget: Int? = null,
    val costs: List<Int>? = null,
) {
    init {
        require(rows.size in 1..MAX_ROWS && limit in 1..MAX_LIMIT && familyLimit in 1..MAX_LIMIT)
        require((budget == null) == (costs == null))
        require(budget == null || budget in 0..MAX_BUDGET)
        require(costs == null || costs.size == rows.size && costs.all { it in 0..MAX_BUDGET })
    }

    /** Reject malformed, reordered and duplicate submissions, including two rows for the same underlying object. */
    fun accepts(indexes: List<Int>): Boolean {
        if (indexes.size !in 1..limit || indexes.any { it !in rows.indices }) return false
        if (indexes.zipWithNext().any { (a, b) -> a >= b }) return false
        if (budget != null && indexes.sumOf { requireNotNull(costs)[it].toLong() } > budget.toLong()) return false
        val items = indexes.map(rows::get)
        return items.distinctBy { it.identity }.size == indexes.size &&
            items.groupingBy { it.family }.eachCount().values.all { it <= familyLimit }
    }

    /** Avoid the process when the earliest possible rows already attain all coverage upper bounds. */
    fun saturated(indexes: List<Int>): Boolean {
        if (!accepts(indexes) || indexes != indexes.indices.toList()) return false
        val upper = minOf(limit, rows.distinctBy { it.identity }.size)
        val current = score(indexes)
        return current.count == upper &&
            current.families == minOf(upper, rows.distinctBy { it.family }.size) &&
            current.topics == minOf(upper, rows.distinctBy { it.family to it.topic }.size)
    }

    /** Re-evaluate in Kotlin instead of trusting a claimed score or permission from the external process. */
    fun score(indexes: List<Int>): PortfolioScore {
        val items = indexes.map(rows::get)
        return PortfolioScore(
            items.distinctBy { it.family }.size,
            items.distinctBy { it.family to it.topic }.size,
            items.size,
            -indexes.sum(),
        )
    }

    /** Count is primary only for a character budget; ordinary portfolios preserve their historical objective. */
    fun compare(first: List<Int>, second: List<Int>): Int {
        val left = score(first)
        val right = score(second)
        return if (budget == null) {
            left.compareTo(right)
        } else {
            compareValuesBy(left, right, PortfolioScore::count, PortfolioScore::families, PortfolioScore::topics, PortfolioScore::order)
        }
    }

    companion object {
        const val MAX_ROWS = 64
        const val MAX_LIMIT = 12
        const val MAX_BUDGET = 1_000_000
    }
}

/** Earlier mentions break ties only when coverage and number of examples are unchanged. */
internal data class PortfolioScore(val families: Int, val topics: Int, val count: Int, val order: Int) : Comparable<PortfolioScore> {
    override fun compareTo(other: PortfolioScore): Int =
        compareValuesBy(this, other, PortfolioScore::families, PortfolioScore::topics, PortfolioScore::count, PortfolioScore::order)
}

/** An absent or incomplete answer leaves the original legal proposal available. */
internal fun interface PortfolioSolver {
    fun solve(problem: PortfolioProblem): List<Int>?
}
