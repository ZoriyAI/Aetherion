package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Goal quotes only come from visible player turns. They never commit a quest or a world effect. */
internal object CampaignInitiative {
    private val refusalQuestion = Regex(
        """(?iuU)\b(?:отказал(?:ся|ась|ись)|отказ(?:а|ы|ов)?|отклонил[аи]?|отверг(?:ла|ли)?|""" +
            """declin(?:e|ed)|reject(?:ed)?|refus(?:e|ed|al)|turn(?:ed)? down)\b""",
    )

    private val declaration = Regex(
        """(?iuU)(?:^|[.!?]\s+)(?:моя цель|мой замысел|наш (?:собственный )?замысел|я (?:выбираю|хочу|намерен[а]?|планирую)|""" +
            """отказываюсь от своей цели|меняю цель|(?:я )?(?:больше не хочу|передумал[аи]?|теперь буду)|""" +
            """my goal|i (?:want to|intend to|choose|abandon my goal|plan to|no longer want|changed my mind|""" +
            """(?:don't|don’t|do not) want))\b""",
    )

    fun include(game: CampaignSessionV2, line: HeroLine, data: ObjectNode) {
        val story = game.base.story
        val progress = story.progress()
        val declined = progress[line.seat].orEmpty().filterValues { it == MoveKind.DECLINE }.keys
        if (declined.isNotEmpty()) data.set<JsonNode>("declinedBySpeaker", trialJson.valueToTree(declined))
        // Refusal removes an invitation. A private question may still recall what the speaker declined.
        if (line.kind == MoveKind.QUESTION && declined.isNotEmpty() && refusalQuestion.containsMatchIn(line.words)) {
            val offers = mapOf(ThreadName.CENTRAL to story.world.central, ThreadName.SIDE to story.world.side)
            data.set<JsonNode>("declinedHistory", trialJson.valueToTree(offers.filterKeys { it in declined }))
        }
        val hidden = game.privateStoryPositions() + game.remarks.orEmpty().map { it.position }
        val quotes = story.history.withIndex().asSequence()
            .filter { it.index !in hidden && it.value.hero.kind == MoveKind.FREE }
            .filter { declaration.containsMatchIn(it.value.hero.words) }
            .associateBy { it.value.hero.seat }.values.map {
                mapOf("seat" to it.value.hero.seat, "position" to it.index + 1, "words" to it.value.hero.words)
            }
        if (quotes.isNotEmpty()) data.set<JsonNode>("playerIntentions", trialJson.valueToTree(quotes))
        val unanimous = declined.filterTo(mutableSetOf()) { thread ->
            story.group.heroes.all { progress[it.seat]?.get(thread) == MoveKind.DECLINE }
        }
        if (line.kind == MoveKind.FREE && unanimous.isNotEmpty()) withholdInvitations(data, unanimous)
    }

    private fun withholdInvitations(data: ObjectNode, declined: Set<ThreadName>) {
        val keys = declined.map { it.name }.toSet()
        for (name in listOf("recent", "recalled")) {
            val turns = data.path(name)
            if (turns.isArray) data.set<JsonNode>(name, trialJson.valueToTree(turns.filterNot { it.at("/hero/thread").asText() in keys }))
        }
        hideRejectedText(data.at("/continuity/evidence"), keys)
        if (declined.size == ThreadName.entries.size) {
            (data.path("world") as? ObjectNode)?.remove(listOf("opening", "need"))
            data.path("people").forEach { (it as? ObjectNode)?.remove("need") }
        }
    }

    // Keep the position, speaker and actual decision available for chronological grounding.
    private fun hideRejectedText(evidence: JsonNode, keys: Set<String>) {
        for (record in evidence) {
            if (record.at("/intention/thread").asText() in keys) {
                (record.path("intention") as? ObjectNode)?.remove("words")
                (record as? ObjectNode)?.remove("outcome")
            }
        }
    }
}
