package ai.aetherion.server

import ai.aetherion.domain.PublicQuoteKey
import ai.aetherion.domain.PublicQuoteKind
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Pairs a visible intention with a later GM report, without asserting that the scene has remained unchanged. */
internal object PublicObservations {
    fun offer(data: ObjectNode, quotes: Map<PublicQuoteKey, String>, english: Boolean): Map<PublicQuoteSpanKey, String> {
        data.remove(listOf("observations", "reports"))
        if (data.path("quoteOnly").asBoolean() || data.at("/current/kind").asText() != "QUESTION") return emptyMap()
        val windows = PublicQuoteSpans.windows(data.path("publicChronology"), quotes)
        val offered = windows.flatMap { (_, moves) ->
            val last = moves.last().key.index
            val report = quotes.getValue(PublicQuoteKey(PublicQuoteKind.REPLY, last))
            moves.dropLast(1).map { move -> PublicQuoteSpanKey(move.key.index, last) to describe(move.words, report, english) }
        }.filter { it.second.isPublicLine() }.take(PublicQuoteSpanKey.MAX_OPTIONS).toMap()
        if (offered.isNotEmpty()) {
            data.set<JsonNode>("observations", trialJson.valueToTree(offered.keys.map { it.observation() }))
            val reports = data.putObject("reports")
            for (row in data.path("publicChronology")) {
                val key = row.path("replyKey").textValue()?.let(PublicQuoteKey::parse) ?: continue
                reports.put(key.encode(), quotes.getValue(key))
            }
        }
        return offered
    }

    private fun describe(words: String, report: String, english: Boolean) = if (english) {
        "Declaration: $words The GM later described the scene: “$report” This record alone cannot confirm the current state."
    } else {
        "Заявка: $words Позже ведущий описал сцену так: «$report» По этой записи нельзя подтвердить, что сейчас всё так же."
    }
}
