package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Lexical contract shared by the constrained decoder and the server that checks the returned evidence. */
object OpeningQuote {
    const val MAX_LENGTH = 120
    private const val MAX_WORDS = 6
    private val word = Regex("[\\p{L}]+")
    private val negative = Regex("(?iuU)\\b(не|нет|без|никаких|no|not|without|never)\\b")
    private val directive = Regex("(?iuU)\\b(придумай|создай|развей|опиши|покажи|generate|create|describe|invent)\\b")

    fun negated(text: String) = negative.containsMatchIn(text)

    fun isLiteral(quote: String, premise: String): Boolean = words(quote).size in 1..MAX_WORDS &&
        !negated(quote) &&
        !directive.containsMatchIn(quote) &&
        grounded(quote, premise)

    fun words(text: String) = word.findAll(text.lowercase().replace('ё', 'е')).map { it.value }.toList()

    /** Exact standalone quotes cannot be cut out of a word or from an immediately negated feature. */
    private fun grounded(quote: String, premise: String): Boolean = Regex(Regex.escape(quote)).findAll(premise).any { found ->
        val before = premise.take(found.range.first)
        val after = premise.drop(found.range.last + 1)
        val bounded = before.lastOrNull()?.isLetter() != true && after.firstOrNull()?.isLetter() != true
        val sentence = before.substring(before.indexOfLast { it in ".!?;" } + 1)
        bounded && !negative.containsMatchIn(words(sentence).takeLast(2).joinToString(" "))
    }

    /** Only a failed extraction pays for alternatives. The campaign accepts at most 1000 premise characters. */
    internal fun alternatives(premise: String): List<String> = buildSet {
        for (clause in premise.split(Regex("[.!?;,:]"))) {
            val spans = word.findAll(clause).map { it.range }.toList()
            for (start in spans.indices) {
                for (end in start until minOf(start + MAX_WORDS, spans.size)) {
                    val quote = clause.substring(spans[start].first, spans[end].last + 1)
                    if (quote.length in 3..MAX_LENGTH && isLiteral(quote, premise)) add(quote)
                }
            }
        }
    }.toList()
}

/** A second request must not simply repeat the same deterministic extraction that already failed. */
internal fun repairOpeningQuotes(data: JsonNode) = data.path("validationError").textValue() == "INVALID_OPENING_ANCHORS" &&
    data.path("openingAnchorsQuery").booleanValue() &&
    !data.has("existingPeople")

internal fun openingQuoteItems(data: JsonNode): Map<String, Any> {
    if (repairOpeningQuotes(data)) {
        val choices = OpeningQuote.alternatives(data.path("premise").asText(""))
        if (choices.isNotEmpty()) return mapOf("type" to "string", "enum" to choices)
    }
    return mapOf("type" to "string", "minLength" to 3, "maxLength" to OpeningQuote.MAX_LENGTH)
}
