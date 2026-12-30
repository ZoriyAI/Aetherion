package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import java.nio.file.Path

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

    protected fun <T> withParty(block: (CampaignBattle, CampaignSessionV2, PartyResult) -> T): T {
        val game = saved()
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, DicePort { faces.removeFirst() })
            block(engine, game, engine.group.resume(game, requireNotNull(game.party)))
        }
    }
}
