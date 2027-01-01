package ai.aetherion.server

import ai.aetherion.catalog.CatalogText
import com.fasterxml.jackson.databind.JsonNode

/** Presentation for explicit explanation/comparison phrases; never used to choose articles or mechanics. */
internal enum class RuleLanguage {
    RU,
    EN,
    ;

    /** Only catalog descriptions reach this formatter. Preserve identifiers, names and authored text. */
    fun reference(text: CatalogText): CatalogText = when (this) {
        EN -> text
        RU -> text.copy(description = dice.replace(text.description) { it.value.replace('d', 'к') })
    }

    companion object {
        private val dice = Regex("""(?U)\b[0-9]*d[0-9]+\b""")

        private val englishExplanation = Regex("(?iuU)^(?:how (?:does|do)|explain the rule|compare|what is the difference between)\\s+")

        // The current campaign has no locale field. Match the public question's explicit language,
        // without adding protocol fields, reading history, or guessing from private campaign data.
        fun from(scene: JsonNode): RuleLanguage {
            val current = scene.path("current")
            val words = if (current.isTextual) current.asText() else current.path("words").asText("")
            return from(words)
        }

        fun from(words: String): RuleLanguage = if (englishExplanation.containsMatchIn(words.trim())) EN else RU
    }
}
