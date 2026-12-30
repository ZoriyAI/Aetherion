package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import java.math.BigDecimal
import java.util.concurrent.atomic.AtomicReference

/** Private transport accounting only: a successful exchange is not accepted tactical advice. */
internal class JevMeasurement(
    private val enabled: Boolean = System.getenv("AETHERION_STORY_METRICS") == "1",
    private val nanoTime: () -> Long = System::nanoTime,
    private val sink: (String) -> Unit = { System.err.println(it) },
) {
    fun transport(call: (started: () -> Unit) -> ByteArray): ByteArray {
        if (!enabled) return call {}
        val startedAt = AtomicReference<Long?>()
        var response: ByteArray? = null
        try {
            return call { startedAt.compareAndSet(null, nanoTime()) }.also { response = it }
        } finally {
            startedAt.get()?.let { start ->
                // A broken diagnostic sink must never discard advice or change gameplay.
                runCatching { sink(line(start, response)) }
            }
        }
    }

    private fun line(start: Long, response: ByteArray?): String {
        val elapsed = ((nanoTime() - start).coerceAtLeast(0) / 1_000_000).coerceAtMost(86_400_000)
        val root = response?.takeIf { it.size in 1..32768 }?.let { runCatching { jevJson.readTree(it) }.getOrNull() }
        val usage = root?.path("usage")
        val outcome = if (response == null) "transport_failure" else "success"
        return "JEV_METRIC calls=1 outcome=$outcome latencyMs=$elapsed" +
            " inputTokens=${tokens(usage?.path("input_tokens"))} outputTokens=${tokens(usage?.path("output_tokens"))}" +
            " cost=${cost(usage?.path("cost"))} noulAnswers=${noulAnswers(root?.path("answers"))}"
    }

    private fun tokens(node: JsonNode?): Long? = node?.takeIf {
        it.isIntegralNumber && it.canConvertToLong() && it.longValue() in 0..1_000_000_000L
    }?.longValue()

    private fun cost(node: JsonNode?): String? = runCatching {
        val value = node?.takeIf { it.isNumber }?.decimalValue() ?: return@runCatching null
        if (value.signum() < 0 || value > BigDecimal("1000000")) return@runCatching null
        if (value.precision() > 24 || value.scale() !in -18..18) return@runCatching null
        value.stripTrailingZeros().toPlainString()
    }.getOrNull()

    private fun noulAnswers(node: JsonNode?): Int? {
        if (node == null || !node.isObject || node.size() > 1024) return null
        val nouls = node.filterNot { it.path("type").textValue() == "choice" && it.path("choice").isTextual }
        if (nouls.any { runCatching { noulScore(it) }.isFailure }) return null
        return nouls.size
    }
}
