package ai.aetherion.server

import java.lang.System.Logger.Level
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.Semaphore

/** A request-scoped projection. IDs are rebuilt even when two unrelated games happen to have the same revision. */
private class PortfolioEncoding {
    private val groups = mutableMapOf<String, Int>()
    private val topics = mutableMapOf<String, Int>()
    private val objects = mutableMapOf<String, Int>()

    fun row(group: String, topic: String, id: String) = PortfolioRow(
        groups.getOrPut(group) { groups.size },
        topics.getOrPut(topic) { topics.size },
        objects.getOrPut(id) { objects.size },
    )
}

/**
 * Selects advice from the caller's existing, visible candidates only. The caller owns eligibility,
 * ordering and the ordinary answer. Failure never removes a legal action or mutates a campaign.
 * [enabled] records operator admission independently of adapter availability; it does not claim solver health.
 */
internal class PortfolioPlanner(val enabled: Boolean, private val solver: PortfolioSolver?) {
    /** Direct injected adapters retain the historical enabled/disabled construction used by consumers and tests. */
    constructor(solver: PortfolioSolver?) : this(solver != null, solver)

    private val available = enabled && solver != null
    private val permit = Semaphore(1)
    private val log = System.getLogger(PortfolioPlanner::class.java.name)

    /**
     * Generic numeric-only boundary. Optional [budget] uses caller-owned nonnegative [cost] units.
     * Weighted pools cannot use equal-cost prefix reduction; oversized pools retain [fallback].
     * An inactive solver never evaluates callbacks. Returned advice must improve the legal baseline.
     */
    fun <T> select(
        scope: PlanningScope,
        candidates: List<T>,
        limit: Int,
        familyLimit: Int,
        family: (T) -> String,
        topic: (T) -> String,
        identity: (T) -> String,
        fallback: List<T>,
        budget: Int? = null,
        cost: (T) -> Int = { 1 },
    ): List<T> {
        if (!available || candidates.isEmpty()) return fallback
        val pool = if (budget == null) reducePortfolio(candidates, limit, familyLimit, family, topic, identity) else candidates
        if (pool.size > PortfolioProblem.MAX_ROWS) {
            report(scope, Level.WARNING, "CAPACITY", candidates.size, 0)
            return fallback
        }
        val problem = prepare(scope, candidates.size) {
            encodePortfolio(pool, limit, familyLimit, family, topic, identity, budget, cost)
        } ?: return fallback
        val baseline = fallback.map(pool::indexOf).sorted()
        if (problem.saturated(baseline)) return fallback
        val indexes = solve(scope, problem) ?: return fallback
        val result = assess(problem, baseline, indexes)
        report(scope, result.level, result.name, candidates.size, indexes.size)
        return if (result == Decision.IMPROVED) indexes.map(pool::get) else fallback
    }

    /** Malformed numeric projections preserve advice; interruption remains visible to the caller. */
    private fun prepare(scope: PlanningScope, size: Int, encode: () -> PortfolioProblem): PortfolioProblem? = try {
        encode()
    } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
        report(scope, Level.WARNING, "CANCELLED", size, 0)
        null
    } catch (_: IllegalArgumentException) {
        report(scope, Level.WARNING, "INVALID_INPUT", size, 0)
        null
    } catch (_: Exception) {
        report(scope, Level.ERROR, "ENCODING_FAILED", size, 0)
        null
    }

    /** Hard feasibility and the existing response are both checked locally before the suggestion can be used. */
    private fun assess(problem: PortfolioProblem, baseline: List<Int>, proposed: List<Int>): Decision {
        if (!problem.accepts(proposed) || proposed.size < baseline.size) return Decision.INVALID
        if (baseline.isEmpty()) return Decision.IMPROVED
        if (!problem.accepts(baseline)) return Decision.INVALID_BASELINE
        return if (problem.compare(proposed, baseline) > 0) Decision.IMPROVED else Decision.UNCHANGED
    }

    private enum class Decision(val level: Level) {
        IMPROVED(Level.INFO),
        UNCHANGED(Level.INFO),
        INVALID(Level.WARNING),
        INVALID_BASELINE(Level.WARNING),
    }

    /** Do not queue one table behind another. An interrupted request must not initiate another external call. */
    private fun solve(scope: PlanningScope, problem: PortfolioProblem): List<Int>? {
        if (Thread.currentThread().isInterrupted || !permit.tryAcquire()) {
            report(scope, Level.WARNING, "BUSY_OR_CANCELLED", problem.rows.size, 0)
            return null
        }
        return try {
            solver?.solve(problem)?.toList().also {
                if (it == null) report(scope, Level.WARNING, "NO_SOLUTION_AVAILABLE", problem.rows.size, 0)
            }
        } catch (failure: InterruptedException) {
            Thread.currentThread().interrupt()
            report(scope, Level.WARNING, "CANCELLED", problem.rows.size, 0)
            null
        } catch (_: Exception) {
            report(scope, Level.ERROR, "ADAPTER_FAILED", problem.rows.size, 0)
            null
        } finally {
            permit.release()
        }
    }

    private fun report(scope: PlanningScope, level: Level, reason: String, size: Int, selected: Int) {
        log.log(level, "component=optimizer scope=$scope reason=$reason candidates=$size selected=$selected")
    }
}

/**
 * Keeps operator admission separate from interpreter availability for [ArchitectVocabulary] and GM consumers.
 * Disabled configuration never reads a path; an unavailable enabled adapter retains caller-owned fallback.
 */
internal fun configuredPortfolioPlanner(read: (String) -> String? = System::getenv): PortfolioPlanner {
    val enabled = optimizerEnabled(read)
    return PortfolioPlanner(enabled, if (enabled) availableSolver(read) else null)
}

/** Only an explicit operator path may run code. Null here means no executable adapter, not operator admission. */
internal fun configuredSolver(read: (String) -> String? = System::getenv): PortfolioSolver? =
    if (optimizerEnabled(read)) availableSolver(read) else null

/** The switch's existing default and strict opt-out semantics have a single configuration authority. */
private fun optimizerEnabled(read: (String) -> String?): Boolean = (read("AETHERION_OPTIMIZER") ?: "1") == "1"

/** Missing, malformed and non-executable interpreter paths fail closed without starting any process. */
private fun availableSolver(read: (String) -> String?): PortfolioSolver? {
    val python = read("AETHERION_ORTOOLS_PYTHON")
    val file = python?.let { runCatching { Path.of(it) }.getOrNull() }
    if (file == null || !file.isAbsolute || !Files.isRegularFile(file) || !Files.isExecutable(file)) {
        System.getLogger(PortfolioPlanner::class.java.name)
            .log(Level.WARNING, "component=optimizer stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE")
        return null
    }
    return OrToolsProcess(requireNotNull(python))
}

/** One shared admission boundary and concurrency limit, with no cache of results or campaign details. */
internal val AdvisoryPortfolio by lazy { configuredPortfolioPlanner() }

/** Projects eligible caller objects once; costs never alter labels or the unweighted ABI. */
private fun <T> encodePortfolio(
    pool: List<T>,
    limit: Int,
    familyLimit: Int,
    family: (T) -> String,
    topic: (T) -> String,
    identity: (T) -> String,
    budget: Int?,
    cost: (T) -> Int,
): PortfolioProblem {
    val encoder = PortfolioEncoding()
    val rows = pool.map { encoder.row(family(it), topic(it), identity(it)) }
    return PortfolioProblem(rows, limit, familyLimit, budget, if (budget == null) null else pool.map(cost))
}
