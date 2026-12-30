package ai.aetherion.domain

/**
 * Time choices in the local commission contract (ADR-0063), in world minutes.
 * Both the model schema and the campaign validator consume this vocabulary.
 * These are product choices, not additional SRD rules or a worker's availability.
 */
object CommissionDurations {
    private val choices = listOf(1, 10, 30, 60)

    /** Return a fresh list, including a job that ends exactly when the agreement expires. */
    fun fitting(remainingMinutes: Long): List<Int> = choices.filter { it <= remainingMinutes }

    /** The JSON string must use the canonical integer form, without rounding or coercion. */
    fun decode(value: String): Int = requireNotNull(choices.singleOrNull { it.toString() == value })

    fun supports(minutes: Int): Boolean = minutes in choices
}
