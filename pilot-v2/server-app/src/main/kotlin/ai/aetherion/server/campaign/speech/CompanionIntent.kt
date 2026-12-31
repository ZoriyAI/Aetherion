package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode

/**
 * Decides whether the entire unresolved move consists of words to a companion.
 * The caller has already verified a single addressee. PLAY leaves adjudication to the normal rules path.
 */
internal object CompanionIntent {
    /** Only this speaker's unresolved declarations inform scope. An ASK is neither an outcome nor a fresh move. */
    fun wordsOnly(line: HeroLine, target: TrialHero, director: StoryPort, clarification: JsonNode?): Boolean {
        val data = buildMap<String, Any> {
            put("current", line.words)
            put("companion", target.character)
            if (clarification != null) put("pendingWords", clarification.unresolvedWords(line.seat))
        }
        return AddressedSpeechIntent.wordsOnly(data, director)
    }
}

/**
 * Shared closed WORDS/PLAY boundary for an already identified companion or resident.
 * This review classifies the entire declaration; it cannot narrate, choose an addressee or enact an outcome.
 * Invalid output fails the move rather than silently discarding a possible independent action.
 */
internal object AddressedSpeechIntent {
    fun wordsOnly(data: Map<String, Any>, director: StoryPort): Boolean {
        val input = data + ("scopeOnly" to true)
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(input))
        return modelOutput {
            require(raw.length in 2..128)
            val answer = trialJson.readTree(raw)
            require(answer.isObject && answer.size() == 1)
            val scope = answer.path("scope").textValue()
            require(scope == "WORDS" || scope == "PLAY")
            scope == "WORDS"
        }
    }
}

/** The bounded window can include its original line or have already moved past it. */
private fun JsonNode.unresolvedWords(seat: String): List<String> {
    val first = required("original")
    val recent = required("recent").map { it.required("hero") }
    val lines = if (recent.firstOrNull() == first) recent else listOf(first) + recent
    return lines.map {
        require(it.path("seat").textValue() == seat && it.path("kind").textValue() == MoveKind.FREE.name)
        requireNotNull(it.required("words").textValue())
    }
}
