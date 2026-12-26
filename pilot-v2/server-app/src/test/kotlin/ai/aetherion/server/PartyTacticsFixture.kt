package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode

internal open class PartyTacticsFixture : CampaignPartyFixture() {
    protected val requests = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.TACTIC) requests.add(trialJson.readTree(context))
        super.gm.propose(role, context)
    }

    protected fun start() {
        assemble()
        invite()
        reveal("p2")
        faces.addAll(listOf(14, 10, 20))
        join()
    }
}
