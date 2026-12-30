package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** A vague addressee does not imply that the speaker wants to hire a third party. */
internal fun ActivityOffer.routesToOrdinarySpeech(line: HeroLine, director: StoryPort): Boolean {
    if (kind != "HIRE_CLARIFY") return kind == "NONE"
    val statement = trialJson.writeValueAsString(mapOf("current" to line.words))
    val raw = director.propose(StoryRole.SERVICE_INTENT, statement)
    return modelOutput {
        require(raw.length in 2..128)
        val obj = trialJson.readTree(raw)
        require(obj.isObject && obj.size() == 1)
        when (obj.path("worker").textValue()) {
            "SELF", "NEITHER" -> true
            "OTHER" -> false
            else -> throw IllegalArgumentException("Unknown work intent")
        }
    }
}
