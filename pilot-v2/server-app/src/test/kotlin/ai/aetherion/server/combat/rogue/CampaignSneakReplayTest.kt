package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignSneakReplayTest : CampaignSneakFixture() {
    @Test
    fun aPreFeatureDaggerHitDoesNotGainAnOfferOrConsumeANewRoll() {
        openParty()
        val game = saved()
        val step = PartyDecision("p1", "WEAPON:resident:opening", listOf(ThrownFace(20, 12), ThrownFace(4, 3)))
        val original = requireNotNull(game.party).copy(decisions = listOf(step))
        val archive = game.copy(party = original)
        val encoded = CampaignDelta.encode(null, archive)
        require("sneakOffer" !in encoded)
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, DicePort { error("Replaying a recorded hit cannot roll") })
            val result = engine.group.resume(game, original)
            assertNull(result.frame.pendingSneak)
            assertEquals(3, result.frame.damage)
            assertEquals(original, result.journal)
            for (marker in listOf(true, false)) {
                val forged = original.copy(decisions = listOf(step.copy(sneakOffer = marker)))
                assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, forged) }
            }
        }
    }

    @Test
    fun aMissCannotClaimAnOfferEvenWhenItHasNoDamageFaces() {
        openParty()
        val game = saved()
        val miss = PartyDecision("p1", "WEAPON:resident:opening", listOf(ThrownFace(20, 1)), sneakOffer = true)
        val forged = requireNotNull(game.party).copy(decisions = listOf(miss))
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, DicePort { error("Invalid save cannot roll") })
            assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, forged) }
        }
    }
}
