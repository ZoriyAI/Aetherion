package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.Random

/** Real pinned CP-SAT is compared to an independent complete subset oracle, not a solver stub. */
internal class WeightedOrToolsTest {
    private fun python(): String {
        val path = System.getenv("AETHERION_TEST_ORTOOLS_PYTHON")
        assumeTrue(!path.isNullOrBlank(), "Optional operator-supplied OR-Tools 9.15.6755 environment")
        return requireNotNull(path)
    }

    @Test
    fun realWeightedLibraryMatchesIndependentExhaustiveOracleAndRepeats() {
        val solver = OrToolsProcess(python())
        val random = Random(179)
        repeat(24) {
            val rows = List(8) { PortfolioRow(random.nextInt(3), random.nextInt(4), random.nextInt(6)) }
            val costs = List(8) { if (it == 0) 0 else random.nextInt(9) }
            val problem = PortfolioProblem(rows, 1 + random.nextInt(5), 1 + random.nextInt(3), random.nextInt(16), costs)
            val actual = requireNotNull(solver.solve(problem))
            val expected = (1 until (1 shl rows.size)).map { bits -> rows.indices.filter { bits and (1 shl it) != 0 } }
                .filter { legal(problem, it) }.maxWithOrNull { a, b -> compareKeys(key(problem, a), key(problem, b)) }
            assertTrue(legal(problem, actual))
            assertEquals(key(problem, requireNotNull(expected)), key(problem, actual))
            if (it == 0) assertEquals(actual, solver.solve(problem))
        }
    }

    @Test
    fun realWeightedLibraryHonorsPackingBoundsAndCountBeforeVariety() {
        val solver = OrToolsProcess(python())
        val rows = List(5) { PortfolioRow(0, it, it) }
        val problem = PortfolioProblem(rows, 4, 4, 2400, listOf(1300, 1200, 400, 400, 400))
        assertEquals(listOf(1, 2, 3, 4), solver.solve(problem))
        val tradeoff = PortfolioProblem(
            listOf(PortfolioRow(0, 0, 0), PortfolioRow(1, 0, 1)) + List(3) { PortfolioRow(2, 1, it + 2) },
            3,
            3,
            3,
            listOf(2, 1, 1, 1, 1),
        )
        val chosen = requireNotNull(solver.solve(tradeoff))
        assertEquals(listOf(1, 2, 3), chosen)
        assertNull(solver.solve(PortfolioProblem(rows, 4, 4, 0, List(5) { 1 })))
        assertEquals(listOf(0, 1, 2, 3), solver.solve(problem.copy(budget = 0, costs = List(5) { 0 })))
        val boundary = PortfolioProblem(List(64) { PortfolioRow(it % 16, it % 8, it) }, 12, 12, 1_000_000, List(64) { 1 })
        assertEquals((0 until 12).toList(), solver.solve(boundary))
    }

    @Test
    fun realPythonAdmissionRejectsMalformedWeightedFieldsBeforeImport() {
        val python = python()
        val source = requireNotNull(javaClass.getResourceAsStream("/optimization/select.py")).use {
            it.readBytes().toString(Charsets.UTF_8)
        }
        val prefix = """{"rows":[[0,0,0]],"limit":1,"familyLimit":1"""
        val suffixes = listOf(
            ",\"budget\":1}", ",\"costs\":[1]}", ",\"budget\":-1,\"costs\":[1]}",
            ",\"budget\":1000001,\"costs\":[1]}", ",\"budget\":true,\"costs\":[1]}",
            ",\"budget\":1,\"costs\":[1.0]}", ",\"budget\":1,\"costs\":[-1]}",
            ",\"budget\":1,\"costs\":[1000001]}", ",\"budget\":1,\"costs\":[]}",
            ",\"budget\":1,\"costs\":[true]}", ",\"budget\":1,\"costs\":[1],\"extra\":0}",
            ",\"budget\":1,\"budget\":2,\"costs\":[1]}",
        )
        suffixes.forEach { suffix ->
            val output = OrToolsChild().exchange((prefix + suffix).toByteArray()) {
                ProcessBuilder(python, "-I", "-B", "-c", source).apply { environment().clear() }
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start()
            }
            assertEquals("{\"status\":\"INVALID_INPUT\"}", output.toString(Charsets.UTF_8))
        }
    }

    /** Oracle admission is independent of PortfolioProblem.accepts and the external model. */
    private fun legal(problem: PortfolioProblem, ids: List<Int>): Boolean {
        val rows = ids.map(problem.rows::get)
        return ids.size <= problem.limit &&
            rows.map { it.identity }.toSet().size == ids.size &&
            rows.groupBy { it.family }.values.all { it.size <= problem.familyLimit } &&
            ids.sumOf { requireNotNull(problem.costs)[it].toLong() } <= requireNotNull(problem.budget).toLong()
    }

    /** Independent lexicographic key prevents comparing the library against its own numeric coefficients. */
    private fun key(problem: PortfolioProblem, ids: List<Int>): List<Int> {
        val rows = ids.map(problem.rows::get)
        return listOf(ids.size, rows.map { it.family }.toSet().size, rows.map { it.family to it.topic }.toSet().size, -ids.sum())
    }

    private fun compareKeys(first: List<Int>, second: List<Int>): Int = first.zip(second)
        .firstOrNull { (a, b) -> a != b }?.let { (a, b) -> a.compareTo(b) } ?: 0
}
