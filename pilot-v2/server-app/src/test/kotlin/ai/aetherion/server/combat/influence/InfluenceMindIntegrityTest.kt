package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class InfluenceMindIntegrityTest : ParleyMindFixture() {
    @Test
    fun preMindSavesHaveExactlyTheSameDeltaAndCannotImportNewWindowsAsLegacy() {
        veteranBattle()
        val before = saved()
        val tree = trialJson.valueToTree<ObjectNode>(before)
        tree.remove(listOf("parleyMind", "parleyMindRevision"))
        val delta = CampaignDelta.encode(null, before)
        assertFalse(delta.contains("parleyMind"))
        assertEquals(before, CampaignDelta.decodeCurrent(tree.toString()))
        CampaignDelta.verifyHead(delta, CampaignDelta.decodeHistory(tree))
        pauseMind()
        val window = requireNotNull(saved().parleyMind)
        val forged = trialJson.valueToTree<ObjectNode>(before.copy(parleyMind = window))
        assertThrows(IllegalArgumentException::class.java) { readPreParty(forged) }
    }

    @Test
    fun identityAndChronologyComeFromTheCommittedActionAndCannotBeReopenedAfterDeclining() {
        veteranBattle()
        pauseMind()
        val open = saved()
        val window = requireNotNull(open.parleyMind)
        val offer = window.offer
        mind(false)
        val refused = saved()
        noRoll { engine ->
            open.validate(engine)
            val foreign = offer.copy(line = offer.line.copy(seat = "p2"))
            for (changed in listOf(foreign, offer.copy(recipient = ResidentKey.SECOND), offer.copy(ceasefire = true))) {
                invalid(open.copy(parleyMind = window.copy(offer = changed)), engine)
            }
            invalid(open.copy(parleyMind = window.copy(openedAt = open.base.revision + 1)), engine)
            invalid(refused.copy(parleyMind = window, base = refused.base.copy(answer = null)), engine)
        }
    }

    @Test
    fun settledTruceChecksReceiptAndPersonalBalanceAgainstTheFinalBattleJournal() {
        veteranBattle(peace = true)
        pauseMind("Дина, предлагаю прекратить бой.")
        val pending = saved()
        faces.add(6)
        mind(true)
        val final = saved()
        noRoll { engine ->
            final.validate(engine)
            invalid(final.copy(parleyMindRevision = pending.base.revision), engine)
            invalid(final.copy(actors = pending.actors), engine)
            invalid(final.copy(parleyMind = pending.parleyMind), engine)
        }
    }

    private fun invalid(state: CampaignSessionV2, engine: CampaignBattle) {
        assertThrows(IllegalArgumentException::class.java) { state.validate(engine) }
    }

    private fun noRoll(block: (CampaignBattle) -> Unit) {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            block(CampaignBattle(catalog, DicePort { error("Validation must only replay saved faces") }))
        }
    }
}
