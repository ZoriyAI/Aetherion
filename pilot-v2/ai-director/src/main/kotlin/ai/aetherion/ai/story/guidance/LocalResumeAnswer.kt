package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Defence at the actual model role boundary: a resumed private answer is only GM QUESTION data.
 * The server owns seat/revision eligibility and bounds the original Narration.reply. No role name
 * inside JSON grants access. Strip the complete quote and flag before settings, guidance and HTTP
 * composition for every other role or move; never copy a sibling field such as player words.
 */
internal fun resumeAnswerContext(role: StoryRole, data: JsonNode): JsonNode {
    if (data !is ObjectNode || !data.has("priorAnswerBeforeBreak") && !data.has("answeredBeforeBreak")) return data
    val filtered = data.deepCopy()
    if (!resumeAnswerAllowed(role, data)) {
        filtered.remove(listOf("answeredBeforeBreak", "priorAnswerBeforeBreak"))
    } else if (!resumeQuoteValid(data.path("priorAnswerBeforeBreak"))) {
        filtered.remove("priorAnswerBeforeBreak")
    }
    return filtered
}

/** The actual request role grants access; labels inside data never participate. */
private fun resumeAnswerAllowed(role: StoryRole, data: JsonNode) = role == StoryRole.GM &&
    data.at("/current/kind").asText() == "QUESTION" &&
    data.path("answeredBeforeBreak").isBoolean &&
    data.path("answeredBeforeBreak").booleanValue()

/** Accept exactly the server's reply-only projection and discard an enlarged object in full. */
private fun resumeQuoteValid(quote: JsonNode) = quote.isObject &&
    quote.fieldNames().asSequence().toSet() == setOf("reply") &&
    quote.path("reply").isTextual &&
    quote.path("reply").textValue().isNotBlank()
