package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** Optional real installed-library check; CI enables it with an absolute AETHERION_TEST_ORTOOLS_PYTHON. */
internal class OrToolsProcessTest {
    @Test
    fun invalidInterpreterNeverReturnsAnInventedSolution() {
        val problem = PortfolioProblem(listOf(PortfolioRow(0, 0, 0)), 1, 1)
        assertNull(OrToolsProcess("python3").solve(problem))
        assertNull(OrToolsProcess("/nonexistent/ortools-test-python").solve(problem))
    }

    @Test
    fun realIsolatedLibraryOptimizesNumericDiversityAndKeepsStableTies() {
        val python = System.getenv("AETHERION_TEST_ORTOOLS_PYTHON")
        assumeTrue(!python.isNullOrBlank(), "Optional operator-supplied OR-Tools 9.15.6755 environment")
        val solver = OrToolsProcess(requireNotNull(python))
        val rows = listOf(
            PortfolioRow(0, 0, 0),
            PortfolioRow(0, 1, 1),
            PortfolioRow(1, 0, 2),
            PortfolioRow(2, 0, 2),
            PortfolioRow(2, 1, 3),
        )
        val problem = PortfolioProblem(rows, 3, 1)
        assertEquals(listOf(0, 2, 4), solver.solve(problem))
        assertEquals(listOf(0, 2, 4), solver.solve(problem))
        val tied = PortfolioProblem(
            listOf(PortfolioRow(0, 0, 0), PortfolioRow(0, 0, 1), PortfolioRow(1, 0, 0), PortfolioRow(1, 0, 1)),
            2,
            1,
        )
        val repeated = requireNotNull(solver.solve(tied))
        assertEquals(repeated, solver.solve(tied))
        val boundary = PortfolioProblem(List(64) { PortfolioRow(it % 16, it % 8, it) }, 12, 12)
        assertEquals((0 until 12).toList(), solver.solve(boundary))
    }
}
