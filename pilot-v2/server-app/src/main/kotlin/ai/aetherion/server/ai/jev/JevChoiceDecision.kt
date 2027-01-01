package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import java.math.BigDecimal

/**
 * Exact scalar admission shared by Choice and Noul; a probability has no units and lies in the closed interval [0, 1].
 * [jevJson] retains provider decimals before this boundary. Text, booleans, null and non-finite numbers are rejected.
 * Scenario thresholds stay with their interpreters; this value never normalizes or rounds evidence.
 */
@JvmInline
internal value class JevProbability private constructor(val value: BigDecimal) {
    companion object {
        /** Reads an already parsed JSON number without coercion or a binary floating-point conversion. */
        fun read(node: JsonNode): JevProbability {
            require(node.isNumber)
            return JevProbability(node.decimalValue().also { require(it in BigDecimal.ZERO..BigDecimal.ONE) })
        }
    }
}

/**
 * One immutable admitted Choice decision for [jevAnswers], [JevResidentFocus] and whole-world presentation selection.
 * Owns the complete bounded distribution, exact mass tolerance and selected identity, but no scenario acceptance policy.
 * The provider's confidence and selected probability are distinct evidence; resident focus intentionally uses only the latter.
 * Parsing and maximum comparison are linear in the admitted vocabulary, with no sampling, normalization or state changes.
 */
internal class JevChoiceDecision private constructor(
    val choice: String,
    val confidence: JevProbability,
    private val probabilities: Map<String, JevProbability>,
) {
    val selectedProbability: JevProbability get() = probabilities.getValue(choice)

    /** False for a tie or a named choice below another candidate; iteration order never breaks ambiguity. */
    val isUniqueMaximum: Boolean
        get() = probabilities.all { (key, score) -> key == choice || score.value < selectedProbability.value }

    companion object {
        // Existing provider mass tolerance, shared by both consumers; endpoints are inclusive and never rounded.
        private val massTolerance = BigDecimal("0.001")

        /** Rejects missing/extra choices and invalid evidence before any consumer can interpret the selected key. */
        fun read(answer: JsonNode, choices: Set<String>): JevChoiceDecision {
            require(choices.isNotEmpty() && choices.none { it.isBlank() })
            require(answer.isObject && answer.required("type").textValue() == "choice")
            val choice = requireNotNull(answer.required("choice").textValue()).also { require(it in choices) }
            val confidence = JevProbability.read(answer.required("confidence"))
            val weights = answer.required("probabilities")
            require(weights.isObject && weights.fieldNames().asSequence().toSet() == choices)
            val probabilities = choices.associateWith { JevProbability.read(weights.required(it)) }
            val mass = probabilities.values.sumOf { it.value }
            require((mass - BigDecimal.ONE).abs() <= massTolerance)
            return JevChoiceDecision(choice, confidence, probabilities)
        }
    }
}
