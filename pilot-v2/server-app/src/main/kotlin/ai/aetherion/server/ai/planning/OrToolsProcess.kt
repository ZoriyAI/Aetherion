package ai.aetherion.server

import java.nio.file.Path

/**
 * Local numeric CP-SAT adapter for [PortfolioSolver], selected by an absolute operator-configured Python
 * executable. The classpath resource owns only generic cardinality optimization; Kotlin admits candidates,
 * owns game rules and independently checks its answer. No shell, inherited secrets or campaign text reach
 * the child. [OrToolsChild] bounds launch, input, partial output and exit under a single wall deadline.
 * Every unavailable, malformed, non-optimal or cancelled attempt returns null with a safe coded diagnostic.
 */
internal class OrToolsProcess(private val python: String) : PortfolioSolver {
    override fun solve(problem: PortfolioProblem): List<Int>? = try {
        val input = OrToolsProtocol.encode(problem)
        val output = OrToolsChild().exchange(input) { launch() }
        OrToolsProtocol.decode(output, problem.rows.size).also {
            report(System.Logger.Level.INFO, "OPTIMAL", "candidate_returned")
        }
    } catch (failure: OrToolsFailure) {
        val level = if (failure.issue == OrToolsIssue.CANCELLED) System.Logger.Level.INFO else System.Logger.Level.WARNING
        report(level, failure.issue.name, "unavailable")
        null
    } catch (_: Exception) {
        report(System.Logger.Level.WARNING, "PROCESS_FAILED", "unavailable")
        null
    }

    /** Trusted classpath code and sanitized numeric stdio replace shell commands and inherited configuration. */
    private fun launch(): Process {
        if (python.isBlank() || !Path.of(python).isAbsolute) throw OrToolsFailure(OrToolsIssue.INVALID_PYTHON)
        val script = javaClass.getResourceAsStream("/optimization/select.py")?.use { it.readNBytes(16385) }
            ?: throw OrToolsFailure(OrToolsIssue.RESOURCE_UNAVAILABLE)
        if (script.size > 16384) throw OrToolsFailure(OrToolsIssue.RESOURCE_UNAVAILABLE)
        val builder = ProcessBuilder(python, "-I", "-B", "-c", script.toString(Charsets.UTF_8))
        builder.environment().apply {
            clear()
            listOf("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
                .forEach { put(it, "1") }
        }
        return builder.redirectError(ProcessBuilder.Redirect.DISCARD).start()
    }

    private fun report(level: System.Logger.Level, reason: String, outcome: String) {
        System.getLogger(OrToolsProcess::class.java.name).log(
            level,
            "component=portfolio_solver stage=solve reason=$reason outcome=$outcome",
        )
    }
}
