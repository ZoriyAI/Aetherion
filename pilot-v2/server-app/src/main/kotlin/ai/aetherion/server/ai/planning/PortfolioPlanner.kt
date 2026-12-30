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
 */
internal class PortfolioPlanner(private val solver: PortfolioSolver?) {
    /** Allows the catalog to avoid expanding its query at all when planning is disabled. */
    val enabled: Boolean get() = solver != null

    private val permit = Semaphore(1)
    private val log = System.getLogger(PortfolioPlanner::class.java.name)

    /** Generic OOP boundary for multiple subsystems. The solver receives no strings, provenance or game IDs. */
    fun <T> select(
        scope: PlanningScope,
        candidates: List<T>,
        limit: Int,
        familyLimit: Int,
        family: (T) -> String,
        topic: (T) -> String,
        identity: (T) -> String,
        fallback: List<T>,
    ): List<T> {
        if (solver == null || candidates.isEmpty()) return fallback
        val pool = reducePortfolio(candidates, limit, familyLimit, family, topic, identity)
        if (pool.size > PortfolioProblem.MAX_ROWS) {
            report(scope, Level.WARNING, "CAPACITY", candidates.size, 0)
            return fallback
        }
        val encoder = PortfolioEncoding()
        val rows = pool.map { encoder.row(family(it), topic(it), identity(it)) }
        val problem = PortfolioProblem(rows, limit, familyLimit)
        val baseline = fallback.map(pool::indexOf).sorted()
        if (problem.saturated(baseline)) return fallback
        val indexes = solve(scope, problem) ?: return fallback
        val result = assess(problem, baseline, indexes)
        report(scope, result.level, result.name, candidates.size, indexes.size)
        return if (result == Decision.IMPROVED) indexes.map(pool::get) else fallback
    }

    /** Hard feasibility and the existing response are both checked locally before the suggestion can be used. */
    private fun assess(problem: PortfolioProblem, baseline: List<Int>, proposed: List<Int>): Decision {
        if (!problem.accepts(proposed) || proposed.size < baseline.size) return Decision.INVALID
        if (baseline.isEmpty()) return Decision.IMPROVED
        if (!problem.accepts(baseline)) return Decision.INVALID_BASELINE
        return if (problem.score(proposed) > problem.score(baseline)) Decision.IMPROVED else Decision.UNCHANGED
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

/** Only an explicit operator path may run code. The packaged launcher resolves its own private environment. */
internal fun configuredSolver(read: (String) -> String? = System::getenv): PortfolioSolver? {
    if ((read("AETHERION_OPTIMIZER") ?: "1") != "1") return null
    val python = read("AETHERION_ORTOOLS_PYTHON") ?: return null
    val file = runCatching { Path.of(python) }.getOrNull()
    if (file == null || !file.isAbsolute || !Files.isRegularFile(file) || !Files.isExecutable(file)) {
        System.getLogger(PortfolioPlanner::class.java.name)
            .log(Level.WARNING, "component=optimizer stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE")
        return null
    }
    return OrToolsProcess(python)
}

/** One shared admission boundary and concurrency limit, with no cache of results or campaign details. */
internal val AdvisoryPortfolio by lazy { PortfolioPlanner(configuredSolver()) }
