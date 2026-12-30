package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** One proposal including actual inference resubmissions; readiness GETs are not model calls. */
data class StoryMeasurement(
    val role: StoryRole,
    val durationMs: Long,
    val completed: Boolean,
    val promptTokens: Long?,
    val completionTokens: Long?,
    val transportRetries: Int = 0,
) {
    val calls: Int get() = 1 + transportRetries
}

internal fun reportStoryMeasurement(sample: StoryMeasurement) {
    if (System.getenv("AETHERION_STORY_METRICS") == "1") {
        System.err.println(
            "STORY_METRICS role=${sample.role} calls=${sample.calls} transportRetries=${sample.transportRetries} " +
                "ms=${sample.durationMs} completed=${sample.completed} input=${sample.promptTokens} output=${sample.completionTokens}",
        )
    }
}

internal fun JsonNode?.tokens(name: String) = this?.path(name)?.takeIf {
    it.isIntegralNumber && it.canConvertToLong() && it.longValue() >= 0
}?.longValue()
