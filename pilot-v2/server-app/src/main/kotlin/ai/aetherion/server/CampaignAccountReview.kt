package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** One bounded read of already public outcomes. Neither the order of JSON keys nor a generated quote is evidence. */
internal class CampaignAccountReview(state: CampaignSessionV2, private val line: HeroLine, private val director: StoryPort) {
    private val history by lazy { CampaignContinuity.project(state, line) }
    val fields get() = history.fields

    private enum class Status { SET, CANCEL, REPORT, OTHER }

    private data class Assessment(val labels: Map<RelatedOutcome, Status>, val purpose: String) {
        val latest = labels.keys.lastOrNull { labels[it] == Status.SET || labels[it] == Status.CANCEL }
    }

    /** A clarification can recall a public fact. It can never execute a proposed action or create an exchange. */
    fun clarify(state: CampaignSessionV2, reply: String): CampaignSessionV2 {
        val reminder = reminder()
        if (reminder != null) return state.copy(base = state.base.copy(answer = reminder))
        val question = Narration(NarrationKind.ASK, reply, "")
        return state.copy(base = state.base.respond(line, director, "", question))
    }

    private fun reminder(): Narration? {
        if (!line.words.trimEnd().endsWith('?') || history.accounts.isEmpty()) return null
        val check = assess(clarification = true)
        val record = check.latest?.takeIf { check.purpose == "QUESTION" } ?: return null
        return Narration(NarrationKind.ANSWER, record.development, "")
    }

    fun focus(context: String): String {
        if (line.kind != MoveKind.FREE || history.accounts.isEmpty()) return context
        val check = assess(clarification = false)
        val labels = check.labels
        val data = trialJson.readTree(context) as ObjectNode
        val continuity = data.required("continuity") as ObjectNode
        continuity.remove("relatedOutcomes")
        if (labels.values.all { it == Status.OTHER }) return data.toString()
        val latest = check.latest
        val focus = data.putObject("accountFocus")
        if (latest == null) {
            focus.put("status", "REPORT")
        } else {
            if (check.purpose == "RESUME") data.put("resumeAccount", true)
            focus.put("status", labels.getValue(latest).name)
            focus.put("position", latest.position).put("reply", latest.reply).put("development", latest.development)
        }
        suppressCopies(data, continuity, history.chain.filterNot { labels[it] == Status.OTHER })
        return data.toString()
    }

    private fun assess(clarification: Boolean): Assessment {
        val input = buildMap {
            put("accounts", history.accounts)
            put("current", line.words)
            if (clarification) put("clarification", true)
        }
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(input))
        return modelOutput {
            require(raw.length in 2..512)
            val tree = trialJson.readTree(raw)
            val expectedSize = history.accounts.size + 1
            require(tree.isObject && tree.size() == expectedSize)
            val labels = history.accounts.associateWith {
                val label = tree.path(it.position.toString())
                require(label.isTextual)
                Status.valueOf(label.textValue())
            }
            val purpose = tree.path("purpose").textValue()
            val allowed = if (clarification) listOf("QUESTION", "ACTION") else listOf("RESUME", "NEW")
            require(purpose in allowed)
            Assessment(labels, purpose)
        }
    }

    private fun suppressCopies(data: ObjectNode, continuity: ObjectNode, hidden: List<RelatedOutcome>) {
        val positions = hidden.map { it.position }.toSet()
        val pairs = hidden.map { it.reply to it.development }.toSet()
        val evidence = continuity.path("evidence").filterNot { it.path("position").intValue() in positions }
        continuity.set<JsonNode>("evidence", trialJson.valueToTree(evidence))
        for (key in listOf("recent", "recalled")) {
            if (!data.has(key)) continue
            val visible = data.path(key).filterNot {
                val gm = it.path("gm")
                (gm.path("reply").textValue() to gm.path("development").textValue()) in pairs
            }
            data.set<JsonNode>(key, trialJson.valueToTree(visible))
        }
        if (hidden.any { it.development == data.path("sharedAchievement").textValue() }) data.remove("sharedAchievement")
    }
}
