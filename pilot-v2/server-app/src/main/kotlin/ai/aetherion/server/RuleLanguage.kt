package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Presentation for the already supported explanation phrases; never used to choose mechanics. */
internal enum class RuleLanguage {
    RU,
    EN,
    ;

    companion object {
        private val englishExplanation = Regex("(?iuU)^(?:how (?:does|do)|explain the rule)\\s+")

        // The current campaign has no locale field. Match the public question's explicit language,
        // without adding protocol fields, reading history, or guessing from private campaign data.
        fun from(scene: JsonNode): RuleLanguage {
            val current = scene.path("current")
            val words = if (current.isTextual) current.asText() else current.path("words").asText("")
            return if (englishExplanation.containsMatchIn(words.trim())) EN else RU
        }
    }
}
