package ai.aetherion.server

import ai.aetherion.ai.OpeningQuote
import ai.aetherion.ai.OpeningQuote.words
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * Grounded defining-place quotes for one fresh opening, composed by [OpeningRoster]. The extractor
 * selects asserted local features; this boundary rejects invented evidence and checks their explicit
 * appearance in place/opening. Limited inflection matching is not semantic understanding or proof
 * of the extractor's interpretation. No facts from another world or saved session are consulted.
 */
internal class OpeningAnchors(private val quotes: List<String>, premise: String) {
    init {
        draftRequirement(quotes.size <= 3 && quotes.distinct().size == quotes.size, INVALID)
        quotes.forEach { quote ->
            draftRequirement(quote.isPublicLine(OpeningQuote.MAX_LENGTH) && OpeningQuote.isLiteral(quote, premise), INVALID)
        }
    }

    val isEmpty get() = quotes.isEmpty()

    /** Input guidance only; the campaign parser never persists these extraction annotations. */
    fun constrain(scene: ObjectNode) {
        if (!isEmpty) scene.set<JsonNode>("openingAnchors", trialJson.valueToTree(quotes))
    }

    /** Each feature must occur positively in a visible opening clause, not merely in a later task. */
    fun verify(draft: JsonNode) {
        draftRequirement(missing(draft).isEmpty(), "OPENING_ANCHOR_MISSING")
    }

    /** The same check supplies focused repair evidence; it never manufactures replacement prose. */
    fun missing(draft: JsonNode): List<String> {
        val visible = listOf("place", "opening").flatMap { draft.path(it).asText().split(Regex("[.!?;,\\n]")) }
        val positive = visible.filterNot(OpeningQuote::negated).map(::words)
        return quotes.filterNot { quote -> positive.any { contains(it, words(quote)) } }
    }

    /** Compare consecutive lexical words; common RU case endings and EN noun plurals may differ. */
    private fun contains(text: List<String>, feature: List<String>): Boolean = text.windowed(feature.size).any { span ->
        span.zip(feature).all { (seen, wanted) -> seen == wanted || stem(seen) == stem(wanted) }
    }

    /** Conservative suffixes avoid accepting mere shared prefixes such as canal/canary. */
    private fun stem(value: String): String =
        if (cyrillic.matches(value)) value.replace(russianEnding, "").takeIf { it.length >= 3 } ?: value else englishStem(value)

    /** Noun plurals only; unrelated Latin words are never accepted through a loose shared prefix. */
    private fun englishStem(value: String): String = when {
        value.endsWith("ies") && value.length > 5 -> value.dropLast(3) + "y"
        englishEs.containsMatchIn(value) -> value.dropLast(2)
        value.endsWith("s") && !value.endsWith("ss") && value.length > 3 -> value.dropLast(1)
        else -> value
    }

    companion object {
        private const val INVALID = "INVALID_OPENING_ANCHORS"
        private val cyrillic = Regex("[а-я]+")
        private val russianEnding =
            Regex("(ыми|ими|ого|его|ому|ему|ами|ями|ых|их|ый|ий|ая|яя|ое|ее|ые|ие|ой|ей|ую|юю|ам|ям|ах|ях|ом|ем|ов|ев|а|я|ы|и|у|ю|е|о)$")
        private val englishEs = Regex("(ches|shes|xes|zes|sses)$")

        /** The retry may explain this one extraction failure, never forward a draft or arbitrary instructions. */
        fun request(query: ObjectNode, scene: ObjectNode) {
            query.put("openingAnchorsQuery", true)
            if (scene.path("validationError").textValue() == INVALID) query.put("validationError", INVALID)
        }

        /** Normalize omitted legacy data before strict creator decoding; edits keep the prior contract. */
        fun prepareReading(tree: ObjectNode, editing: Boolean) {
            if (!tree.has("openingAnchors")) {
                tree.putArray("openingAnchors")
                return
            }
            val anchors = tree.path("openingAnchors")
            draftRequirement(!editing && anchors.isArray && anchors.size() <= 3 && anchors.all { it.isTextual }, INVALID)
        }
    }
}
