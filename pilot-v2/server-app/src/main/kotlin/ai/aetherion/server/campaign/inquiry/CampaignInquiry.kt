package ai.aetherion.server

import ai.aetherion.ai.StoryPort

/** Keep confirmed public quotations separate from new proposals until the private reply is produced. */
internal class CampaignInquiry(private val director: StoryPort, private val engine: CampaignBattle, private val hire: ServiceDirector) {
    fun answer(state: CampaignSessionV2, cmd: CampaignCommand, line: HeroLine, prompt: String, context: String): CampaignSessionV2 =
        modelOutput {
            val offer = when (val result = WitnessInquiry(director, line.words).question(prompt)) {
                is PublicQuote -> return@modelOutput state.copy(base = state.base.respond(line, director, context, result.narration()))
                is SceneOffer -> result
            }
            if (offer.kind == "MY_LAST_REPLY") {
                return@modelOutput state.personalRecall(line, offer, context)
            }
            if (offer.serviceQuestion()) {
                hire.resolve(state, line, cmd, offer.kind)
            } else if (offer.kind.startsWith("NEWS_")) {
                PlaceNews(state, line).answer(offer, cmd)
            } else {
                val answer = CampaignMarketAnswers(state, engine).answer(offer, line)
                val next = state.copy(base = state.base.respond(line, director, context, answer))
                if (offer.kind == "ANSWER" && answer.reply == offer.reply) next.rememberReply(line) else next
            }
        }
}

private fun SceneOffer.serviceQuestion(): Boolean {
    val service = kind.startsWith("HIRE_") || kind in setOf("MY_HIRES", "MY_WORK")
    if (service) require(reply.isEmpty() && development.isEmpty())
    return service
}
