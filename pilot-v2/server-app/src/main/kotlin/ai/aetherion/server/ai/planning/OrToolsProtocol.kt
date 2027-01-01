package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Closed diagnostics never contain interpreter paths, exception messages or campaign facts. */
internal enum class OrToolsIssue {
    INVALID_INPUT,
    INVALID_PYTHON,
    RESOURCE_UNAVAILABLE,
    PROCESS_FAILED,
    BUSY,
    OUTPUT_LIMIT,
    DEADLINE,
    CANCELLED,
    INVALID_RESPONSE,
    UNKNOWN,
    FEASIBLE,
    INFEASIBLE,
    MODEL_INVALID,
    UNAVAILABLE,
    ERROR,
    CLEANUP_FAILED,
}

/** Adapter-private failure keeps untrusted process messages outside the operator log. */
internal class OrToolsFailure(val issue: OrToolsIssue) : RuntimeException()

/**
 * Numeric wire boundary for [OrToolsProcess]. [PortfolioProblem] owns admission and the caller
 * independently checks returned feasibility/objective; no story, identities or rules cross this ABI.
 */
internal object OrToolsProtocol {
    const val MAX_INPUT = 4096
    const val MAX_OUTPUT = 1024

    /** Encodes bounded labels and cardinalities, adding numeric costs and budget only when requested. */
    fun encode(problem: PortfolioProblem): ByteArray {
        if (problem.rows.size !in 1..64 || problem.limit !in 1..12 || problem.familyLimit !in 1..12) {
            throw OrToolsFailure(OrToolsIssue.INVALID_INPUT)
        }
        val rows = problem.rows.map { row ->
            listOf(row.family, row.topic, row.identity).also { values ->
                if (values.any { it !in 0..63 }) throw OrToolsFailure(OrToolsIssue.INVALID_INPUT)
            }
        }
        val request = linkedMapOf<String, Any>("rows" to rows, "limit" to problem.limit, "familyLimit" to problem.familyLimit)
        if (problem.budget != null) {
            request["budget"] = problem.budget
            request["costs"] = requireNotNull(problem.costs)
        }
        return trialJson.writeValueAsBytes(request).also { if (it.size > MAX_INPUT) throw OrToolsFailure(OrToolsIssue.INVALID_INPUT) }
    }

    /** Accepts only a complete, optimal, strictly typed response; non-optimal statuses never fake a solution. */
    fun decode(bytes: ByteArray, rowCount: Int): List<Int> {
        if (bytes.size > MAX_OUTPUT) throw OrToolsFailure(OrToolsIssue.OUTPUT_LIMIT)
        val root = trialJson.readTree(bytes) ?: throw OrToolsFailure(OrToolsIssue.INVALID_RESPONSE)
        checkStatus(root)
        val indexes = root.path("indexes")
        if (!indexes.isArray || indexes.size() !in 1..12) invalid()
        val result = indexes.map { decodeIndex(it, rowCount) }
        if (result.zipWithNext().any { (before, after) -> before >= after }) invalid()
        return result
    }

    /** Status and exact fields are checked before the independent index/value admission. */
    private fun checkStatus(root: JsonNode) {
        if (!root.isObject || !root.path("status").isTextual) invalid()
        val status = root.path("status").textValue()
        val expected = if (status == "OPTIMAL") setOf("status", "indexes") else setOf("status")
        if (root.fieldNames().asSequence().toSet() != expected) invalid()
        if (status == "OPTIMAL") return
        val issue = childIssues.firstOrNull { it.name == status }
        throw OrToolsFailure(issue ?: OrToolsIssue.INVALID_RESPONSE)
    }

    private fun decodeIndex(value: JsonNode, rowCount: Int): Int {
        if (!value.isIntegralNumber || !value.canConvertToInt() || value.intValue() !in 0 until rowCount) invalid()
        return value.intValue()
    }

    private val childIssues = setOf(
        OrToolsIssue.UNKNOWN,
        OrToolsIssue.FEASIBLE,
        OrToolsIssue.INFEASIBLE,
        OrToolsIssue.MODEL_INVALID,
        OrToolsIssue.INVALID_INPUT,
        OrToolsIssue.UNAVAILABLE,
        OrToolsIssue.ERROR,
    )

    private fun invalid(): Nothing = throw OrToolsFailure(OrToolsIssue.INVALID_RESPONSE)
}
