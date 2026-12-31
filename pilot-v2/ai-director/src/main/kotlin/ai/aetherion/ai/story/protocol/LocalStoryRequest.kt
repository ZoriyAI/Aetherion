package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/**
 * Request-scoped decoding and transport budgets over one parsed public context.
 *
 * [LocalStoryAdapter] composes these settings with [LocalStorySchema]. Extraction has a short timeout;
 * ordinary narrative modes retain their established token and sampling budgets.
 */
internal class LocalStoryRequest(role: StoryRole, val data: JsonNode) {
    private val openingRoster = LocalOpeningRosterStory.enabled(role, data)
    val readTimeout = if (openingRoster) 8000 else 240000

    /** Short extraction keeps its active inference limit even when the local service has to restart. */
    fun budget(started: Long) = LocalModelBudget(readTimeout, started, separateReadiness = openingRoster)

    val temperature = when {
        // Choosing a public record is evidence retrieval even though the request shares the GM role.
        role == StoryRole.GM && data.at("/current/kind").asText() == "QUESTION" && data.path("quoteKeys").any() -> 0.0
        openingRoster || role.evidenceOnly || role == StoryRole.ACTIVITY -> 0.0
        role == StoryRole.ARCHITECT &&
            data.has("openingVariation") &&
            !data.has("validationError") &&
            !data.has("knowledgeMenu") -> 0.82
        else -> 0.35
    }
    val tokenBudget = when {
        openingRoster -> 1024
        // Only fresh world drafts include the complete initial roster and place history.
        role == StoryRole.ARCHITECT && data.has("openingVariation") && !data.has("knowledgeMenu") -> 1800
        else -> ordinaryTokenBudget(role, data)
    }

    private fun ordinaryTokenBudget(role: StoryRole, data: JsonNode) = when {
        role == StoryRole.ACCOUNT_REVIEW -> 96
        role.evidenceOnly -> 48
        data.has("knowledgeMenu") -> 72
        LocalWorkStory.isAssessment(role, data) -> 320
        LocalInfluenceStory.isVoice(role, data) -> 240
        LocalInfluenceStory.isAssessment(role, data) -> 128
        role in setOf(StoryRole.TACTIC, StoryRole.ACTIVITY) -> 160
        else -> 900
    }
}
