package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** A contradictory rest proposal is never permission to pass time or to perform a different activity. */
internal fun StoryPort.classifyActivity(context: String, words: String): ActivityOffer {
    val raw = propose(StoryRole.ACTIVITY, context)
    val initial = modelOutput {
        require(raw.length in 2..8192)
        val node = trialJson.readTree(raw)
        require(node.isObject && node.size() == 2 && node.all { it.isTextual })
        val kind = requireNotNull(node.path("kind").textValue())
        val reply = requireNotNull(node.path("reply").textValue())
        if (kind in setOf("SHORT", "LONG") && reply.isNotEmpty()) null else ActivityOffer(kind, reply)
    }
    if (initial != null) return initial
    val reduced = trialJson.createObjectNode().put("current", words)
    reduced.putArray("activities")
    val previous = trialJson.readTree(context)
    for (key in listOf("clarification", "incomingCompanion")) {
        previous.get(key)?.let { reduced.set<com.fasterxml.jackson.databind.JsonNode>(key, it) }
    }
    val correction = propose(StoryRole.ACTIVITY, reduced.toString())
    return modelOutput {
        val offer = decodeStory(correction, ActivityOffer::class.java)
        require(offer.kind == "ASK" || offer.kind == "NONE")
        offer
    }
}
