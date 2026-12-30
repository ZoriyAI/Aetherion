package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** One transport attempt. A separate model proposal (e.g. draft regeneration) is a new call. */
data class StoryMeasurement(
    val role: StoryRole,
    val durationMs: Long,
    val completed: Boolean,
    val promptTokens: Long?,
    val completionTokens: Long?,
) {
    val calls: Int get() = 1
    val transportRetries: Int get() = 0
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
