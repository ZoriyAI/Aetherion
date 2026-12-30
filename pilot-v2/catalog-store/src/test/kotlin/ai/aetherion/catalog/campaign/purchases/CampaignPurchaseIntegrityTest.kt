package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignPurchaseIntegrityTest {
    @Test
    fun `invalid purchase metadata rolls back snapshot event object and projection`() = withPurchaseCampaign { path, storage ->
        invalidPurchaseMetadata().forEach { purchase ->
            assertThrows(StorageFailure.Unavailable::class.java, {
                appendPurchase(storage, purchasedWeapon(image = purchaseImage(purchase)))
            }, purchase)
            assertEquals(1, storage.load(sampleSave().campaignId)!!.stateVersion)
            assertEquals(1, storage.history(sampleSave().campaignId, -1, 2).size)
            assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_objects WHERE object_key LIKE 'item:%'"))
        }
    }

    @Test
    fun `purchase needs initial owner as parent basis stowed state and confirmation`() = withPurchaseCampaign { _, storage ->
        listOf(
            purchasedWeapon(parent = "hero:p2"),
            purchasedWeapon(parent = null),
            purchasedWeapon(basis = null),
            purchasedWeapon(image = purchaseImage(held = true)),
        ).forEach { weapon -> assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(storage, weapon) } }
        assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(storage, verb = "GEAR") }
        appendPurchase(storage)
    }

    @Test
    fun `purchase provenance cannot be removed changed or retroactively invented`() = withPurchaseCampaign { _, storage ->
        appendPurchase(storage)
        listOf(
            gearImage("hero:p2", false),
            purchaseImage("null"),
            purchaseImage("{\"seller\":\"resident:opening\",\"priceCp\":201}"),
            purchaseImage("{\"seller\":\"resident:second\",\"priceCp\":200}"),
        ).forEach { state ->
            assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(storage, purchasedWeapon(image = state), 3, "GEAR") }
        }
        appendPurchase(storage, purchasedWeapon(key = "item:gift", image = gearImage("hero:p1", false)), 3, "GEAR")
        assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(storage, purchasedWeapon(key = "item:gift"), 4) }
    }

    @Test
    fun `same seller and basis cannot sell another instance even after transfer`() = withPurchaseCampaign { path, storage ->
        appendPurchase(storage)
        appendPurchase(storage, purchasedWeapon(image = purchaseImage(owner = "hero:p2")), 3, "GEAR")
        assertThrows(StorageFailure.Unavailable::class.java) { appendPurchase(storage, purchasedWeapon(key = "item:another"), 4) }
        appendPurchase(storage, purchasedWeapon(key = "item:other-basis", basis = "weapon:club"), 4)
        appendPurchase(
            storage,
            purchasedWeapon(key = "item:other-seller", image = purchaseImage("{\"seller\":\"resident:second\",\"priceCp\":200}")),
            5,
        )
        assertEquals("3", queryTestText(path, "SELECT count(*) FROM campaign_weapon_purchases"))
    }
}

private fun invalidPurchaseMetadata() = listOf(
    "null", "[]", "200", "true", "\"receipt\"", "{}",
    "{\"seller\":\"resident:opening\"}",
    "{\"priceCp\":200}",
    "{\"seller\":null,\"priceCp\":200}",
    "{\"seller\":\"\",\"priceCp\":200}",
    "{\"seller\":\"hero:p2\",\"priceCp\":200}",
    "{\"seller\":\"resident:absent\",\"priceCp\":200}",
    "{\"seller\":\"resident:opening\",\"priceCp\":null}",
    "{\"seller\":\"resident:opening\",\"priceCp\":0}",
    "{\"seller\":\"resident:opening\",\"priceCp\":-1}",
    "{\"seller\":\"resident:opening\",\"priceCp\":2.5}",
    "{\"seller\":\"resident:opening\",\"priceCp\":200.0}",
    "{\"seller\":\"resident:opening\",\"priceCp\":\"200\"}",
    "{\"seller\":\"resident:opening\",\"priceCp\":true}",
    "{\"seller\":\"resident:opening\",\"priceCp\":9223372036854775808}",
    "{\"seller\":\"resident:opening\",\"priceCp\":200,\"extra\":1}",
    "{\"seller\":\"resident:opening\",\"priceCp\":200,\"priceCp\":201}",
)
