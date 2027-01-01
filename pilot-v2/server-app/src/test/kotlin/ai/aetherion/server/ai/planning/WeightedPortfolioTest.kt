package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The text budget remains caller policy; numeric advice cannot exceed it or worsen the fallback. */
internal class WeightedPortfolioTest {
    private val options = (0..4).toList()
    private val costs = listOf(1300, 1200, 400, 400, 400)
    private val fallback = listOf(0, 2, 3)

    private fun pick(
        solver: PortfolioSolver?,
        pool: List<Int> = options,
        baseline: List<Int> = fallback,
        budget: Int = 2400,
        cost: (Int) -> Int = costs::get,
    ) = PortfolioPlanner(solver).select(
        PlanningScope.GM_CONTEXT, pool, 4, 4, { "same" }, { it.toString() }, { it.toString() }, baseline,
        budget = budget, cost = cost,
    )

    @Test
    fun actualCostsPermitMoreCardsWithoutWeakeningKotlinFeasibility() {
        val planner = PortfolioSolver { problem ->
            assertEquals(2400, problem.budget)
            assertEquals(costs, problem.costs)
            assertFalse(problem.accepts(listOf(0, 1)))
            assertTrue(problem.accepts(listOf(1, 2, 3, 4)))
            listOf(1, 2, 3, 4)
        }
        assertEquals(listOf(1, 2, 3, 4), pick(planner))
        listOf(null, listOf(0, 1, 2), listOf(2, 3), listOf(1, 2, 3), listOf(4, 3, 2, 1), listOf(1, 2, 2, 3)).forEach { answer ->
            assertSame(fallback, pick(PortfolioSolver { answer }))
        }
    }

    @Test
    fun weightedCountPrecedesDiversityButUnweightedObjectiveRemainsUnchanged() {
        val rows = listOf(PortfolioRow(0, 0, 0), PortfolioRow(1, 0, 1)) + List(3) { PortfolioRow(2, 1, it + 2) }
        val ordinary = PortfolioProblem(rows, 3, 3)
        val weighted = ordinary.copy(budget = 3, costs = List(5) { 1 })
        assertTrue(ordinary.compare(listOf(0, 1), listOf(2, 3, 4)) > 0)
        assertTrue(weighted.compare(listOf(0, 1), listOf(2, 3, 4)) < 0)
        val aliases = PortfolioProblem(listOf(PortfolioRow(0, 0, 0), PortfolioRow(1, 1, 0)), 2, 1, 2, listOf(1, 1))
        assertFalse(aliases.accepts(listOf(0, 1)))
        assertFalse(ordinary.copy(budget = 3, costs = List(5) { 1 }, familyLimit = 1).accepts(listOf(2, 3)))
    }

    @Test
    fun inactiveAndCapacityPathsDoNotReadCostsOrLoseLateCheapRows() {
        assertSame(fallback, pick(null, cost = { error("must not evaluate") }))
        var calls = 0
        val tooLarge = (0..64).toList()
        assertSame(
            fallback,
            pick(
                PortfolioSolver {
                    calls++
                    error("must not solve")
                },
                tooLarge,
                cost = { error("capacity") },
            ),
        )
        assertEquals(0, calls)
        val largeCosts = List(64) { if (it < 60) 2400 else 400 }
        val selected = pick(PortfolioSolver { listOf(60, 61, 62, 63) }, (0..63).toList(), listOf(0), cost = largeCosts::get)
        assertEquals(listOf(60, 61, 62, 63), selected)
    }

    @Test
    fun malformedCostsAndProviderFailureRetainExactFallback() {
        val never = PortfolioSolver { error("must not solve invalid input") }
        listOf(-1, PortfolioProblem.MAX_BUDGET + 1, Int.MAX_VALUE).forEach { invalid ->
            assertSame(fallback, pick(never, cost = { invalid }))
            assertSame(fallback, pick(never, budget = invalid))
        }
        assertSame(fallback, pick(never, cost = { error("private callback detail") }))
        assertSame(fallback, pick(PortfolioSolver { error("private solver detail") }))
        val rows = listOf(PortfolioRow(0, 0, 0))
        listOf<List<Int>?>(null, emptyList(), listOf(-1), listOf(Int.MAX_VALUE), listOf(1, 2)).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { PortfolioProblem(rows, 1, 1, 1, invalid) }
        }
        assertThrows(IllegalArgumentException::class.java) { PortfolioProblem(rows, 1, 1, null, listOf(1)) }
    }

    @Test
    fun zeroAndMaximumBudgetsAreExactAndCancellationIsPreserved() {
        val zero = PortfolioProblem(listOf(PortfolioRow(0, 0, 0)), 1, 1, 0, listOf(0))
        assertTrue(zero.accepts(listOf(0)))
        assertFalse(zero.copy(costs = listOf(1)).accepts(listOf(0)))
        val bound = zero.copy(budget = PortfolioProblem.MAX_BUDGET, costs = listOf(PortfolioProblem.MAX_BUDGET))
        assertTrue(bound.accepts(listOf(0)))
        try {
            assertSame(fallback, pick(PortfolioSolver { error("must not solve") }, cost = { throw InterruptedException() }))
            assertTrue(Thread.currentThread().isInterrupted)
        } finally {
            Thread.interrupted()
        }
    }
}
