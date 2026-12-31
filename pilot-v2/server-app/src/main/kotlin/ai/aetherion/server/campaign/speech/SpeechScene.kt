package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import com.fasterxml.jackson.databind.node.ObjectNode

internal class SpeechScene(private val recall: EpisodeRecall?, private val engine: CampaignBattle, private val references: GmReferences?) {
    fun context(
        id: CampaignId,
        state: CampaignSessionV2,
        line: HeroLine,
        history: CampaignAccountReview,
        clarification: ObjectNode? = null,
    ): String {
        if (line.thread != null) return CampaignThreadReaction.context(state, line)
        val visible = state.withPublicHistory(omitRemarks = true)
        val base = visible.base
        val journal = base.story.history.dropLast(6)
        val recalled = try {
            recall?.search(id, line, journal).orEmpty().filter { it in journal }.take(2)
        } catch (_: Exception) {
            emptyList()
        }
        val tree = trialJson.readTree(base.story.context(line, recalled)) as ObjectNode
        tree.set<ObjectNode>("continuity", trialJson.valueToTree(history.fields))
        if (line.kind == MoveKind.FREE && clarification != null) tree.set<ObjectNode>("clarification", clarification)
        CompanionSpeech.actionSeat(state, line, clarification != null)?.let { tree.put("companionRecipient", it) }
        state.includeAchievement(tree, line.seat)
        state.includeLocalChange(tree)
        state.includeRage(tree, line.seat)
        if (line.kind == MoveKind.QUESTION) {
            state.addQuestionTopics(tree, engine, line)
            references?.forQuestion(tree, line) { state.publicView(engine) }
        }
        if (state.battle != null) tree.put("duelClosed", true)
        state.includeResidents(tree)
        CampaignInitiative.include(state, line, tree)
        tree.put("restMinutesElapsed", state.minute)
        return tree.toString()
    }
}

private fun CampaignSessionV2.includeAchievement(tree: ObjectNode, seat: String) {
    val ledger = growth ?: return
    if (ledger.evidence == null) return
    val latest = ledger.latestEvidence()
    tree.put("sharedAchievement", base.story.history[latest].gm.development)
    tree.put("heroLevel", levelFor(ledger.gains[seat]).value)
}

private fun CampaignSessionV2.addQuestionTopics(tree: ObjectNode, engine: CampaignBattle, line: HeroLine) {
    val services = ServiceTopics(this, line).questions()
    if (services.isNotEmpty()) tree.set<ObjectNode>("serviceTopics", trialJson.valueToTree(services))
    val news = PlaceNews(this, line).topics()
    if (news.isNotEmpty()) tree.set<ObjectNode>("newsTopics", trialJson.valueToTree(news))
    val memory = AidMemory(this, engine, line).topics()
    if (memory.isNotEmpty()) tree.set<ObjectNode>("memoryTopics", trialJson.valueToTree(memory))
    val topics = CampaignMarketAnswers(this, engine).topics()
    if (topics.isNotEmpty()) tree.set<ObjectNode>("marketTopics", trialJson.valueToTree(topics))
}
