package ai.aetherion.server

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteKind
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** The model can only submit a [SceneOffer]. Trusted text is selected on the server. */
internal sealed interface InquiryReply

/** A historical amount inside a quotation is neither a new price nor a receipt. */
internal data class PublicQuote(val text: String) : InquiryReply {
    fun narration() = Narration(NarrationKind.ANSWER, text, "")
}

/** Request-scoped handles over the filtered scene, never over raw commands, vector hits or private questions. */
internal class PublicSceneQuotes private constructor(
    private val quotes: Map<PublicQuoteKey, String>,
    private val spans: Map<PublicQuoteSpanKey, PublicSpanText>,
    private val observations: Map<PublicQuoteSpanKey, String>,
    private val english: Boolean,
    private val evidence: PublicOutcomeEvidence,
) {
    /** Give the selector exact texts without requiring index arithmetic on overlapping windows. */
    fun includeSelections(data: ObjectNode) {
        val menu = data.putObject("selections")
        quotes.forEach { (key, text) -> menu.put(key.encode(), text) }
        spans.forEach { (key, span) -> menu.put(key.encode(), span.selection()) }
        data.remove(listOf("recent", "publicChronology", "group", "observations"))
    }

    /** Re-check the observed object without showing the model its first guess or unrelated player declarations. */
    fun review(offer: SceneOffer, select: (Map<String, String>) -> List<String>): InquiryReply {
        val original = resolve(offer)
        val span = PublicQuoteSpanKey.parseObservation(offer.kind) ?: return original
        val words = quotes.getValue(PublicQuoteKey(PublicQuoteKind.WORDS, span.first))
        return evidence.answer(span.first, words, english, select)
    }

    /** Ordinary questions may combine declarations and results; disputed-source quotation stays on [resolve]. */
    fun reviewSequence(
        offer: SceneOffer,
        compact: ((Map<String, String>) -> List<String>)? = null,
        select: (Map<String, String>) -> PublicOutcomeEvidence.Selection,
    ): InquiryReply {
        val original = resolve(offer)
        val span = requireNotNull(PublicQuoteSpanKey.parse(offer.kind))
        return evidence.sequence(span, original as PublicQuote, english, compact, select)
    }

    /** An unsupported or stale handle must never fall through as model-authored narration. */
    fun resolve(offer: SceneOffer): InquiryReply {
        if (PublicQuoteSpanKey.isObservation(offer.kind)) {
            require(offer.development.isEmpty())
            val key = requireNotNull(PublicQuoteSpanKey.parseObservation(offer.kind))
            return PublicQuote(requireNotNull(observations[key]) { "Unknown public observation" })
        }
        if (PublicQuoteSpanKey.isReserved(offer.kind)) {
            require(offer.development.isEmpty())
            val key = requireNotNull(PublicQuoteSpanKey.parse(offer.kind)) { "Invalid public quotation span" }
            return PublicQuote(requireNotNull(spans[key]) { "Unknown public quotation span" }.text)
        }
        if (!PublicQuoteKey.isReserved(offer.kind)) return offer
        require(offer.development.isEmpty())
        val key = requireNotNull(PublicQuoteKey.parse(offer.kind))
        return PublicQuote(requireNotNull(quotes[key]) { "Unknown public quotation" })
    }

    companion object {
        fun offer(data: ObjectNode): PublicSceneQuotes {
            val speakers = data.at("/group/heroes").associate { it.path("seat").asText() to it.path("character").asText() }
            val menu = QuoteMenu(speakers)
            data.remove("quoteKeys")
            val fields = listOf("/recent", "/recalled", "/continuity/evidence", "/publicChronology")
            fields.asSequence().flatMap { data.at(it).asSequence() }.filterIsInstance<ObjectNode>().forEach(menu::include)
            if (menu.entries.isNotEmpty()) {
                data.set<JsonNode>("quoteKeys", trialJson.valueToTree(menu.entries.keys.map { it.encode() }))
            }
            val spans = PublicQuoteSpans.offer(data, menu.entries)
            val english = data.at("/group/worldTerms/locale").asText() == "EN"
            val observations = PublicObservations.offer(data, menu.entries, english)
            val evidence = PublicOutcomeEvidence(data, menu.entries, observations.keys, spans.keys, menu.authors)
            return PublicSceneQuotes(menu.entries, spans, observations, english, evidence)
        }
    }
}

/** Only the original append position within this request can join projections. Unpositioned recall stays independent. */
private class QuoteMenu(private val speakers: Map<String, String>) {
    val entries = linkedMapOf<PublicQuoteKey, String>()

    /** Names admitted by [QuoteSource] follow WORDS identity, never a parsed display quotation. */
    val authors = linkedMapOf<PublicQuoteKey, String>()
    private val indexed = mutableMapOf<Int, IndexedValue<QuoteSource>>()
    private var next = 1

    fun include(row: ObjectNode) {
        row.remove(listOf("wordsKey", "replyKey", "recapKey"))
        val source = QuoteSource.read(row, speakers) ?: return
        val position = row.path("position").takeIf { it.isInt && it.intValue() > 0 }?.intValue()
        val known = position?.let(indexed::get)
        if (known != null) {
            require(known.value == source) { "Conflicting public history at one position" }
            source.attach(row, known.index, entries, authors)
        } else if (next <= PublicQuoteKey.MAX_INDEX) {
            val index = next++
            if (position != null) indexed[position] = IndexedValue(index, source)
            source.attach(row, index, entries, authors)
        }
    }
}

/** One validated public move and its own result. Rendering cannot create a campaign action. */
private data class QuoteSource(val seat: String, val name: String, val words: String, val reply: String) {
    /** Publish display quotations and their validated author together under the same request-local identity. */
    fun attach(row: ObjectNode, index: Int, entries: MutableMap<PublicQuoteKey, String>, authors: MutableMap<PublicQuoteKey, String>) {
        fun publish(field: String, kind: PublicQuoteKind, value: String) {
            val key = PublicQuoteKey(kind, index)
            entries[key] = value
            row.put(field, key.encode())
        }
        publish("wordsKey", PublicQuoteKind.WORDS, words)
        authors[PublicQuoteKey(PublicQuoteKind.WORDS, index)] = name
        publish("replyKey", PublicQuoteKind.REPLY, reply)
        val recap = "$words $reply"
        if (recap.isPublicLine()) publish("recapKey", PublicQuoteKind.RECAP, recap)
    }

    companion object {
        fun read(row: ObjectNode, speakers: Map<String, String>): QuoteSource? {
            val line = row.get("hero") ?: row.path("intention")
            val answer = row.get("gm") ?: row.path("outcome")
            if (line.path("kind").asText() != "FREE" || answer.path("kind").asText() != "SCENE") return null
            val seat = line.path("seat").asText()
            val name = speakers[seat]?.takeIf { it.isPublicLine(80) } ?: return null
            val words = line.path("words").textValue()?.takeIf { it.isPublicLine(512) } ?: return null
            val reply = answer.path("reply").textValue()?.takeIf { it.isPublicLine() } ?: return null
            return QuoteSource(seat, name, "$name — «$words»", reply)
        }
    }
}
