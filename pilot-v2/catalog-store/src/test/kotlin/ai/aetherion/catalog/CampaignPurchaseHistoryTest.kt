package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignPurchaseHistoryTest {
    @Test
    fun `purchase keeps buyer through transfer reload and tombstone`() = withPurchaseCampaign { path, storage ->
        val first = purchasedWeapon()
        appendPurchase(storage, first)
        val transferred = first.copy(state = purchaseImage(owner = "hero:p2"))
        appendPurchase(storage, transferred, 3, "GEAR")
        appendPurchase(storage, transferred.copy(state = purchaseImage(owner = "hero:p2", held = true)), 4, "GEAR")
        assertEquals(
            "item:operation-2:resident:opening:hero:p1:200:2:weapon:dagger:hero:p1",
            queryTestText(
                path,
                "SELECT object_key||':'||seller_key||':'||buyer_key||':'||price_cp||':'||revision||':'||basis||':'||parent_key " +
                    "FROM campaign_purchase_trail",
            ),
        )
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { reopened ->
            assertEquals(listOf(first, transferred), reopened.history(sampleSave().campaignId, 1, 3).flatMap { it.objects })
            appendPurchase(reopened, first.copy(state = null), 5, "GEAR")
            assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(reopened, purchasedWeapon(key = "item:restock"), 6) }
        }
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_weapon_purchases"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
    }

    @Test
    fun `identical seller and basis in two games remain independent`() = withPurchaseCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        createPurchaseCampaign(storage, right)
        appendPurchase(storage)
        appendPurchase(storage, save = right)
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_weapon_purchases"))
        assertEquals("2", queryTestText(path, "SELECT count(DISTINCT game_id) FROM campaign_purchase_trail"))
        assertEquals("2", queryTestText(path, "SELECT count(DISTINCT session_id) FROM campaign_purchase_trail"))
    }
}
