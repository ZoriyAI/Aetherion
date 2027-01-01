package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.DoubleNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigDecimal

/** Direct decimal mathematics and negative admission contracts; no provider or campaign state is involved. */
internal class JevChoiceDecisionTest {
    private val choices = setOf("alpha", "beta", "abstain")

    private fun answer(weights: String, confidence: String = "0.8", choice: String = "alpha"): JsonNode = jevJson.readTree(
        """{"type":"choice","choice":"$choice","confidence":$confidence,"probabilities":$weights}""",
    )

    @Test
    fun decimalEvidenceBelowThresholdNeverRoundsUpThroughDouble() {
        val exact = "0.799999999999999999999999999999999999"
        val decision = JevChoiceDecision.read(answer("""{"alpha":$exact,"beta":0.2,"abstain":0}""", exact), choices)
        assertEquals(0, decision.confidence.value.compareTo(BigDecimal(exact)))
        assertEquals(0, decision.selectedProbability.value.compareTo(BigDecimal(exact)))
        assertTrue(decision.confidence.value < BigDecimal("0.80"))
        assertTrue(decision.selectedProbability.value < BigDecimal("0.80"))
    }

    @Test
    fun distributionMassToleranceIncludesBothExactEndpointsAndRejectsTheirNeighbours() {
        for (rest in listOf("0.199", "0.200", "0.201")) {
            val result = JevChoiceDecision.read(answer("""{"alpha":0.8,"beta":$rest,"abstain":0}"""), choices)
            assertTrue(result.isUniqueMaximum)
        }
        for (rest in listOf("0.19899999999999999999999999999", "0.20100000000000000000000000001")) {
            assertThrows(IllegalArgumentException::class.java) {
                JevChoiceDecision.read(answer("""{"alpha":0.8,"beta":$rest,"abstain":0}"""), choices)
            }
        }
    }

    @Test
    fun permutationAndDecimalScaleDoNotChangeMaximumOrIdentity() {
        val variants = listOf(
            """{"alpha":0.8,"beta":0.2,"abstain":0}""",
            """{"abstain":0.00,"beta":2e-1,"alpha":0.800000}""",
        )
        for (weights in variants) {
            val decision = JevChoiceDecision.read(answer(weights), choices.reversed().toSet())
            assertEquals("alpha", decision.choice)
            assertEquals(0, decision.selectedProbability.value.compareTo(BigDecimal("0.8")))
            assertTrue(decision.isUniqueMaximum)
        }
    }

    @Test
    fun tiedAndNonMaximalNamedChoicesAreExplicitlyAmbiguous() {
        for (weights in listOf(
            """{"alpha":0.5,"beta":0.5,"abstain":0}""",
            """{"alpha":0.4,"beta":0.6,"abstain":0}""",
        )) {
            assertFalse(JevChoiceDecision.read(answer(weights), choices).isUniqueMaximum)
        }
    }

    @Test
    fun malformedDistributionsCannotBypassSharedAdmission() {
        val invalid = listOf(
            "null", "[]", """{"alpha":1,"beta":0}""", """{"alpha":1,"beta":0,"abstain":0,"other":0}""",
            """{"alpha":"0.8","beta":0.2,"abstain":0}""", """{"alpha":true,"beta":0.2,"abstain":0}""",
            """{"alpha":null,"beta":0.2,"abstain":0}""", """{"alpha":1.01,"beta":0,"abstain":0}""",
            """{"alpha":0.8,"beta":0.3,"abstain":-0.1}""", """{"alpha":0,"beta":0,"abstain":0}""",
        )
        for (weights in invalid) {
            assertThrows(IllegalArgumentException::class.java) { JevChoiceDecision.read(answer(weights), choices) }
        }
        val valid = """{"alpha":0.8,"beta":0.2,"abstain":0}"""
        for (confidence in listOf("null", "true", "\"0.8\"", "-0.01", "1.01")) {
            assertThrows(IllegalArgumentException::class.java) { JevChoiceDecision.read(answer(valid, confidence), choices) }
        }
        assertThrows(IllegalArgumentException::class.java) { JevChoiceDecision.read(answer(valid, choice = "other"), choices) }
        assertThrows(IllegalArgumentException::class.java) { JevChoiceDecision.read(answer(valid), emptySet()) }
    }

    @Test
    fun scalarAdmissionIsSharedWithNoulAndRejectsNonFiniteNumbers() {
        for (value in listOf("0", "1", "0.299999999999999999999999999999999")) {
            val noul: JsonNode = jevJson.readTree("""{"type":"noul","noul":$value}""")
            assertEquals(0, noulScore(noul).compareTo(JevProbability.read(jevJson.readTree(value)).value))
        }
        for (value in listOf(Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY)) {
            assertThrows(IllegalArgumentException::class.java) { JevProbability.read(DoubleNode(value)) }
        }
    }
}
