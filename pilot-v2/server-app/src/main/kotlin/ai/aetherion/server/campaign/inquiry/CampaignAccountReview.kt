package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** One bounded read of already public outcomes. Neither the order of JSON keys nor a generated quote is evidence. */
internal class CampaignAccountReview(state: CampaignSessionV2, private val line: HeroLine, private val director: StoryPort) {
    private val history by lazy { CampaignContinuity.project(state, line) }
    val fields get() = history.fields
    val incoming by lazy {
        if (line.kind == MoveKind.FREE && line.thread == null && line.seat == state.base.active) state.incomingCompanion() else null
    }

    private enum class Status { SET, CANCEL, REPORT, OTHER }

    private data class Assessment(val labels: Map<RelatedOutcome, Status>, val purpose: String) {
        val latest = labels.keys.lastOrNull { labels[it] == Status.SET || labels[it] == Status.CANCEL }
    }

    private val reviewed by lazy { assess(clarification = false) }

    fun respond(state: CampaignSessionV2): CampaignSessionV2? {
        if (history.accounts.isEmpty()) return RemarkQuestion.answer(state, line, director)
        return when (line.kind) {
            MoveKind.FREE -> statement(state, reviewed)
            MoveKind.QUESTION -> answer(state)
            else -> null
        }
    }

    private fun statement(state: CampaignSessionV2, check: Assessment): CampaignSessionV2? {
        val record = check.latest ?: return null
        if (check.labels[record] != Status.SET) return null
        return AccountSpeech.record(state, line, record, director)
    }

    private fun answer(state: CampaignSessionV2): CampaignSessionV2? {
        val notes = state.remarks ?: return null
        if (notes.none { note -> note.source != null && history.accounts.any { it.position == note.source + 1 } }) return null
        val check = assess(clarification = true)
        val record = check.latest ?: return null
        if (check.purpose != "QUESTION" || check.labels[record] != Status.SET) return null
        val answer = AccountSpeech.recall(state, record) ?: return null
        return state.copy(base = state.base.respond(line, director, "", answer))
    }

    /** A proposal may end in a question. Record its words first, never execute an ambiguous action. */
    fun clarify(state: CampaignSessionV2, reply: String, clarification: ObjectNode?): CampaignSessionV2? {
        if (history.accounts.isNotEmpty()) {
            val check = if (line.words.trimEnd().endsWith('?')) assess(clarification = true) else reviewed
            statement(state, check)?.let { return it }
            val record = check.latest
            if (record != null && check.purpose == "QUESTION") {
                val reminder = AccountSpeech.recall(state, record) ?: Narration(NarrationKind.ANSWER, record.development, "")
                return state.copy(base = state.base.copy(answer = reminder))
            }
        }
        if (answeredRepeat(reply, clarification)) return null
        val question = Narration(NarrationKind.ASK, reply, "")
        return state.copy(base = state.base.respond(line, director, "", question))
    }

    /** Only new input after a verbatim repeat yields to the GM. A repeat never authorizes an action. */
    private fun answeredRepeat(reply: String, clarification: ObjectNode?): Boolean {
        val recent = clarification?.path("recent") ?: return false
        if (recent.lastOrNull()?.at("/hero/words")?.asText() == line.words) return false
        return recent.any { it.at("/gm/kind").asText() == "ASK" && it.at("/gm/reply").asText() == reply }
    }

    fun focus(context: String): String {
        if (line.kind != MoveKind.FREE || history.accounts.isEmpty()) return context
        val check = reviewed
        val labels = check.labels
        val data = trialJson.readTree(context) as ObjectNode
        val continuity = data.required("continuity") as ObjectNode
        continuity.remove("relatedOutcomes")
        if (labels.values.all { it == Status.OTHER }) return data.toString()
        val latest = check.latest
        val focus = data.putObject("accountFocus")
        if (latest == null) {
            focus.put("status", "REPORT")
            // The report can be untrue. That it was said is still part of the public scene.
            val speech = data.putArray("reportedSpeech")
            for (entry in labels.filterValues { it == Status.REPORT }.keys) {
                speech.addObject().put("position", entry.position).put("reply", entry.reply)
            }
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
            incoming?.let { put("incomingCompanion", it) }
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
