package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The optimizer may improve an informational subset but cannot grant permissions or invent evidence. */
internal class PortfolioPlannerTest {
    private val rows = listOf("A-1-X", "A-1-Y", "B-2-Z", "B-3-X", "C-3-T")

    private fun pick(planner: PortfolioPlanner, options: List<String> = rows, baseline: List<String> = options.take(2)) = planner.select(
        PlanningScope.GM,
        options,
        2,
        2,
        { it.take(1) },
        { it.substring(2, 3) },
        { it.takeLast(1) },
        baseline,
    )

    @Test
    fun invalidUnknownOrInferiorSolutionsLeaveTheLegalResponseUntouched() {
        val initial = rows.take(2)
        val attacks =
            listOf(null, emptyList(), listOf(-1), listOf(0), listOf(0, 5), listOf(2, 0), listOf(0, 3), listOf(0, 0), listOf(0, 2, 4))
        attacks.forEach { ids -> assertEquals(initial, pick(PortfolioPlanner { ids })) }
        assertEquals(initial, pick(PortfolioPlanner { error("provider failure") }))
        assertEquals(initial, pick(PortfolioPlanner(null)))
        assertEquals(listOf(rows[0], rows[2]), pick(PortfolioPlanner { listOf(0, 1) }, baseline = listOf(rows[0], rows[2])))
    }

    @Test
    fun sameNumbersInIndependentWorldsResolveToDifferentLocalObjects() {
        val seen = mutableListOf<PortfolioProblem>()
        val planner = PortfolioPlanner { problem ->
            seen.add(problem)
            listOf(0, 2)
        }
        assertEquals(listOf("A-1-X", "B-2-Z"), pick(planner))
        assertEquals(listOf("A-1-R", "B-2-N"), pick(planner, rows.map { it.replace("X", "R").replace("Z", "N") }))
        assertEquals(2, seen.size)
        assertEquals(seen.first(), seen.last())
    }

    @Test
    fun noSpawnForAlreadyOptimalOrOversizedDistinctTopicSets() {
        var calls = 0
        val planner = PortfolioPlanner {
            calls++
            emptyList()
        }
        val simple = rows.take(2)
        assertEquals(simple, pick(planner, simple))
        val large = (0..68).map { it.toString() }
        val original = large.take(2)
        assertEquals(original, planner.select(PlanningScope.CATALOG, large, 2, 2, { it }, { it }, { it }, original))
        assertEquals(0, calls)
    }

    @Test
    fun compressionKeepsLateGroupsAndSharedIdentitiesDoNotCompeteWithThemselves() {
        val many = List(110) { "A-1-$it" } + "B-1-0" + "C-2-3"
        val selected = reducePortfolio(many, 4, 2, { it.take(1) }, { it.substring(2, 3) }, { it.drop(4) })
        assertEquals(many.take(4) + many.takeLast(2), selected)
        val separate = many.take(110) + "B-1-120"
        assertEquals(separate.take(2) + separate.last(), reducePortfolio(separate, 4, 2, { it.take(1) }, { it.take(3) }, { it }))
    }

    @Test
    fun globalAndPerFamilyBoundsBelongToKotlin() {
        val problem = PortfolioProblem(listOf(PortfolioRow(0, 0, 0), PortfolioRow(0, 1, 1), PortfolioRow(1, 1, 2)), 2, 1)
        assertFalse(problem.accepts(listOf(0, 1)))
        assertTrue(problem.accepts(listOf(0, 2)))
        assertThrows(IllegalArgumentException::class.java) { PortfolioRow(-1, 1, 1) }
        assertThrows(IllegalArgumentException::class.java) { PortfolioProblem(problem.rows, 13, 2) }
    }

    @Test
    fun offDoesNotEvenReadTheInterpreterPath() {
        assertNull(configuredSolver { key -> if (key == "AETHERION_OPTIMIZER") "0" else error("read path") })
        assertNull(configuredSolver { key -> if (key == "AETHERION_OPTIMIZER") "unknown" else error("read path") })
        assertNull(configuredSolver { key -> if (key == "AETHERION_OPTIMIZER") "1" else "relative" })
    }
}
