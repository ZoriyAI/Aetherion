package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

/** The server alone knows which resident can testify. The model only selects the requested source. */
internal class WitnessInquiry(private val director: StoryPort, private val words: String) {
    fun question(context: String): SceneOffer {
        val data = trialJson.readTree(context) as ObjectNode
        val topic = data.path("newsTopics").fieldNames().asSequence().singleOrNull()
        if (topic == null || topic == "NEWS_CLARIFY" || !data.path("continuity").path("relatedOutcomes").isEmpty) {
            return reviewTestimony(ordinary(context), context, director)
        }
        return when (select("SOURCE")) {
            "PAST" -> confirm(topic)
            "PRESENT" -> detail(data)
            "OTHER" -> {
                data.remove("newsTopics")
                ordinary(data.toString()).also { require(!it.kind.startsWith("NEWS_")) }
            }
            else -> throw IllegalArgumentException("Invalid question source")
        }
    }

    private fun ordinary(context: String): SceneOffer {
        val first = decodeStory(director.propose(StoryRole.GM, context), SceneOffer::class.java)
        if (first.kind != "ANSWER" || first.reply.isNotBlank() || first.development.isNotEmpty()) return first
        // An empty payload is correct for a topic selector, never for an ordinary private answer.
        val request = trialJson.readTree(context) as ObjectNode
        request.remove(listOf("marketTopics", "memoryTopics", "serviceTopics", "newsTopics"))
        request.put("answerOnly", true)
        val repair = decodeStory(director.propose(StoryRole.GM, request.toString()), SceneOffer::class.java)
        require(repair.kind == "ANSWER" && repair.development.isEmpty() && repair.reply.isPublicLine())
        return repair
    }

    private fun confirm(topic: String) = when (select("CONFIRM")) {
        "PAST" -> SceneOffer(topic, "", "")
        "OTHER" -> answer("Вас интересуют недавние события или то, что происходит сейчас?")
        else -> throw IllegalArgumentException("Invalid witness confirmation")
    }

    private fun detail(data: ObjectNode): SceneOffer {
        val opening = data.at("/world/opening").textValue()
        val change = data.at("/localChange/change").textValue()
        val details = buildMap {
            put("opening", opening)
            if (change != null) put("change", change)
        }
        return when (select("DETAIL", details)) {
            "OPENING" -> answer(opening)
            "CHANGE" -> answer(requireNotNull(change))
            "UNKNOWN" -> answer("Пока не удаётся различить эту деталь. Что хотите проверить внимательнее?")
            else -> throw IllegalArgumentException("Invalid observation source")
        }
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
