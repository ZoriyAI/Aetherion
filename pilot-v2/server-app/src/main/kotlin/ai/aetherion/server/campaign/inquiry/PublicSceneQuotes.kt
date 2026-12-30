package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** The model can only submit a [SceneOffer]. Trusted text is selected on the server. */
internal sealed interface InquiryReply

/** A historical amount inside a quotation is neither a new price nor a receipt. */
internal data class PublicQuote(val text: String) : InquiryReply {
    fun narration() = Narration(NarrationKind.ANSWER, text, "")
}

/** Request-scoped handles over the filtered scene, never over raw commands, vector hits or private questions. */
internal class PublicSceneQuotes private constructor(private val quotes: Map<String, String>) {
    /** Copy the committed text intact. Even a model-supplied paraphrase cannot overwrite an identified source. */
    fun resolve(offer: SceneOffer): InquiryReply {
        if (!offer.kind.startsWith("WORDS_") && !offer.kind.startsWith("REPLY_")) return offer
        require(offer.development.isEmpty())
        val text = requireNotNull(quotes[offer.kind]) { "Unknown public quotation" }
        return PublicQuote(text)
    }

    companion object {
        /** Each source uses two fields of the same exchange. A repeated display name never joins unrelated turns. */
        fun offer(data: ObjectNode): PublicSceneQuotes {
            val speakers = data.at("/group/heroes").associate { it.path("seat").asText() to it.path("character").asText() }
            val sources = linkedMapOf<String, String>()
            for (field in listOf("/recent", "/recalled", "/continuity/evidence")) {
                data.at(field).filterIsInstance<ObjectNode>().forEach { add(it, speakers, sources) }
            }
            if (sources.isNotEmpty()) data.set<JsonNode>("quoteKeys", trialJson.valueToTree(sources.keys))
            return PublicSceneQuotes(sources)
        }

        private fun printable(name: String, words: String, reply: String) =
            name.isPublicLine(80) && words.isPublicLine(512) && reply.isPublicLine()

        private fun add(row: ObjectNode, speakers: Map<String, String>, sources: MutableMap<String, String>) {
            val line = row.get("hero") ?: row.path("intention")
            val answer = row.get("gm") ?: row.path("outcome")
            if (line.path("kind").asText() != "FREE" || answer.path("kind").asText() != "SCENE") return
            val name = speakers[line.path("seat").asText()] ?: return
            val words = line.path("words").textValue() ?: return
            val reply = answer.path("reply").textValue() ?: return
            if (!printable(name, words, reply)) return
            val index = sources.size / 2 + 1
            row.put("wordsKey", "WORDS_$index").put("replyKey", "REPLY_$index")
            sources["WORDS_$index"] = "$name — «$words»"
            sources["REPLY_$index"] = reply
        }
    }
}
