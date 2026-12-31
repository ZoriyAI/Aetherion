package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.PublicQuoteSpanKey
import com.fasterxml.jackson.databind.node.ObjectNode

/** The server alone knows which resident can testify. The model only selects the requested source. */
internal class WitnessInquiry(private val director: StoryPort, private val words: String) {
    fun question(context: String): InquiryReply {
        val data = trialJson.readTree(context) as ObjectNode
        val topic = data.path("newsTopics").fieldNames().asSequence().singleOrNull()
        if (topic == null || topic == "NEWS_CLARIFY" || !data.path("continuity").path("relatedOutcomes").isEmpty) {
            return reviewed(context)
        }
        return when (select("SOURCE")) {
            "PAST" -> confirm(topic, data)
            "PRESENT" -> detail(data)
            "OTHER" -> {
                data.remove("newsTopics")
                withoutNews(data)
            }
            else -> throw IllegalArgumentException("Invalid question source")
        }
    }

    private fun withoutNews(data: ObjectNode) = ordinary(data.toString()).also {
        require(it !is SceneOffer || !it.kind.startsWith("NEWS_"))
    }

    private fun reviewed(context: String) = when (val result = ordinary(context)) {
        is PublicQuote -> result
        is SceneOffer -> reviewTestimony(result, context, director)
    }

    private fun ordinary(context: String): InquiryReply {
        val scene = trialJson.readTree(context) as ObjectNode
        val quotes = PublicSceneQuotes.offer(scene)
        val raw = director.propose(StoryRole.GM, scene.toString())
        val offer = decodeStory(raw, SceneOffer::class.java)
        val first = if (PublicQuoteSpanKey.isReserved(offer.kind) && !scene.path("quoteOnly").asBoolean()) {
            quotes.reviewSequence(offer, ::compactSequence) { reports ->
                val review = mapOf("witnessInquiry" to "SEQUENCE", "current" to words, "reports" to reports)
                PublicOutcomeEvidence.decodeSequence(director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(review)))
            }
        } else {
            quotes.review(offer) { reports ->
                val review = mapOf("witnessInquiry" to "OBSERVATION", "reports" to reports, "current" to words)
                PublicOutcomeEvidence.decode(director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(review)))
            }
        }
        if (first !is SceneOffer || first.kind != "ANSWER" || first.development.isNotEmpty()) return first
        val review = NarrationReview()
        val down = DownedNarration(scene)
        val issue = review.answerIssue(first, 1, down) ?: return first
        // Recompose from the original visible facts. Do not trim, echo the failed draft or reopen source selection.
        val request = trialJson.readTree(context) as ObjectNode
        request.remove(listOf("marketTopics", "memoryTopics", "serviceTopics", "newsTopics"))
        request.put("answerOnly", true)
        request.put("narrationIssue", issue.name)
        val repair = decodeStory(director.propose(StoryRole.GM, request.toString()), SceneOffer::class.java)
        val failure = review.answerIssue(repair, 2, down)
        if (failure == NarrationIssue.RESIDENT_DOWN) {
            return answer(ResidentPresence.notice(scene.at("/group/worldTerms/locale").asText() == "EN").reply)
        }
        if (failure != null) throw RejectedNarration(failure)
        return repair
    }

    private fun compactSequence(reports: Map<String, String>): List<String> {
        val review = mapOf("witnessInquiry" to "COMPACT_SEQUENCE", "current" to words, "reports" to reports)
        return PublicOutcomeEvidence.decode(director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(review)))
    }

    private fun confirm(topic: String, data: ObjectNode) = when (select("CONFIRM")) {
        "PAST" -> SceneOffer(topic, "", "")
        "OTHER" -> disputedSource(data)
        else -> throw IllegalArgumentException("Invalid witness confirmation")
    }

    /** A disputed news request may be about the heroes. Reuse public evidence only, never a new story. */
    private fun disputedSource(data: ObjectNode): InquiryReply {
        val clarification = if (data.at("/group/worldTerms/locale").asText() == "EN") {
            answer("Are you asking about recent events or what is happening now?")
        } else {
            answer("Вас интересуют недавние события или то, что происходит сейчас?")
        }
        val visible = data.deepCopy().retain("current", "group", "publicChronology", "recent")
        visible.put("quoteOnly", true)
        val quotes = PublicSceneQuotes.offer(visible)
        if (visible.path("quoteKeys").isEmpty) return clarification
        quotes.includeSelections(visible)
        val raw = director.propose(StoryRole.GM, visible.toString())
        val offer = decodeStory(raw, SceneOffer::class.java)
        return quotes.resolve(offer) as? PublicQuote ?: clarification
    }

    private fun detail(data: ObjectNode): InquiryReply {
        val opening = data.at("/world/opening").textValue()
        val change = data.at("/localChange/change").textValue()
        val details = buildMap {
            put("opening", opening)
            if (change != null) put("change", change)
        }
        return when (select("DETAIL", details)) {
            "OPENING" -> if (data.path("people").any { it.path("down").booleanValue() }) {
                withoutNews(data.apply { remove("newsTopics") })
            } else {
                answer(opening)
            }
            "CHANGE" -> answer(requireNotNull(change))
            "UNKNOWN" -> checkPublicMemory(data)
            else -> throw IllegalArgumentException("Invalid observation source")
        }
    }

    /** A two-part question may concern a player-created fact absent from the opening and place news. */
    private fun checkPublicMemory(data: ObjectNode): InquiryReply {
        val visible = data.deepCopy()
        PublicSceneQuotes.offer(visible)
        if (!visible.path("quoteKeys").isEmpty) {
            data.remove("newsTopics")
            return withoutNews(data)
        }
        return answer("Пока не удаётся различить эту деталь. Что хотите проверить внимательнее?")
    }

    private fun answer(text: String) = SceneOffer("ANSWER", text, "")

    private fun select(stage: String, details: Map<String, String> = emptyMap()): String {
        val context = mapOf("witnessInquiry" to stage) + details + ("current" to words)
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(context))
        require(raw.length in 2..128)
        val result = trialJson.readTree(raw)
        require(result.isObject && result.size() == 1)
        return requireNotNull(result.path("source").textValue())
    }
}
