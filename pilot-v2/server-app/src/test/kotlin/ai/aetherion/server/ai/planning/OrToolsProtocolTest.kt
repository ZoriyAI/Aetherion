package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Numeric subprocess admission rejects type confusion and fake or incomplete solver successes. */
internal class OrToolsProtocolTest {
    @Test
    fun wireContainsOnlyBoundedLabelsAndLimits() {
        val problem = PortfolioProblem(listOf(PortfolioRow(1, 2, 3)), 4, 2)
        val encoded = OrToolsProtocol.encode(problem)
        val tree = trialJson.readTree(encoded)
        assertEquals(setOf("rows", "limit", "familyLimit"), tree.fieldNames().asSequence().toSet())
        assertEquals(listOf(1, 2, 3), tree.path("rows").single().map { it.intValue() })
        assertFalse(encoded.toString(Charsets.UTF_8).contains("identity"))
        assertEquals(listOf(0), OrToolsProtocol.decode("""{"status":"OPTIMAL","indexes":[0]}""".toByteArray(), 1))
    }

    @Test
    fun weightedWireAddsOnlyNumericBudgetAndCostsAndPlainBytesStayIdentical() {
        val problem = PortfolioProblem(listOf(PortfolioRow(1, 2, 3)), 4, 2)
        assertEquals("""{"rows":[[1,2,3]],"limit":4,"familyLimit":2}""", OrToolsProtocol.encode(problem).toString(Charsets.UTF_8))
        val tree = trialJson.readTree(OrToolsProtocol.encode(problem.copy(budget = 2400, costs = listOf(1300))))
        assertEquals(setOf("rows", "limit", "familyLimit", "budget", "costs"), tree.fieldNames().asSequence().toSet())
        assertEquals(2400, tree.path("budget").intValue())
        assertEquals(listOf(1300), tree.path("costs").map { it.intValue() })
        val boundary = PortfolioProblem(List(64) { PortfolioRow(63, 63, it) }, 12, 12, 1_000_000, List(64) { 1_000_000 })
        assertTrue(OrToolsProtocol.encode(boundary).size <= OrToolsProtocol.MAX_INPUT)
    }

    @Test
    fun malformedOrNonOptimalResultsCannotBecomeAnEmptyOrPartialSuccess() {
        val rejected = listOf(
            "", "{}", "null", "[]", "{", """{"status":"OPTIMAL","indexes":[]}""",
            """{"status":"OPTIMAL","indexes":[0.0]}""", """{"status":"OPTIMAL","indexes":[true]}""",
            """{"status":"OPTIMAL","indexes":[0,0]}""", """{"status":"OPTIMAL","indexes":[1,0]}""",
            """{"status":"OPTIMAL","indexes":[2]}""", """{"status":"OPTIMAL","indexes":[-1]}""",
            """{"status":"OPTIMAL","indexes":[0],"extra":1}""",
            """{"status":"OPTIMAL","indexes":[0]} {}""",
            """{"status":"OPTIMAL","status":"OPTIMAL","indexes":[0]}""",
            """{"status":"UNKNOWN","indexes":[0]}""", """{"status":"NEW_FAILURE"}""",
        )
        rejected.forEach { response ->
            assertThrows(Exception::class.java) { OrToolsProtocol.decode(response.toByteArray(), 2) }
        }
    }

    @Test
    fun nonOptimalStatusesKeepTheirOwnClosedReasonAndContainNoIndexes() {
        listOf("UNKNOWN", "FEASIBLE", "INFEASIBLE", "MODEL_INVALID", "INVALID_INPUT", "UNAVAILABLE", "ERROR").forEach { status ->
            val failure = assertThrows(OrToolsFailure::class.java) {
                OrToolsProtocol.decode("""{"status":"$status"}""".toByteArray(), 2)
            }
            assertEquals(status, failure.issue.name)
        }
        assertEquals(
            OrToolsIssue.OUTPUT_LIMIT,
            assertThrows(OrToolsFailure::class.java) { OrToolsProtocol.decode(ByteArray(1025), 2) }.issue,
        )
    }
}
