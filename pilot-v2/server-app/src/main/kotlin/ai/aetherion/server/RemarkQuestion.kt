package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole

/** Only an immediately preceding public statement can supply an otherwise unanchored follow-up. */
internal object RemarkQuestion {
    fun answer(state: CampaignSessionV2, line: HeroLine, director: StoryPort): CampaignSessionV2? {
        if (line.kind != MoveKind.QUESTION) return null
        val history = state.base.story.history
        val note = state.remarks?.lastOrNull()?.takeIf { it.position == history.lastIndex } ?: return null
        val index = note.source ?: return null
        val context = mapOf("current" to line.words, "speechQuestion" to true)
        val raw = director.propose(StoryRole.ACCOUNT_REVIEW, trialJson.writeValueAsString(context))
        val topic = modelOutput {
            require(raw.length in 2..128)
            val tree = trialJson.readTree(raw)
            require(tree.isObject && tree.size() == 1)
            tree.path("topic").textValue().also { require(it in listOf("OTHER", "CONSENT")) }
        }
        if (topic == "OTHER") return null
        val source = history[index].gm
        val evidence = RelatedOutcome(index + 1, source.reply, source.development)
        val answer = requireNotNull(AccountSpeech.recall(state, evidence))
        return state.copy(base = state.base.respond(line, director, "", answer))
    }
}
