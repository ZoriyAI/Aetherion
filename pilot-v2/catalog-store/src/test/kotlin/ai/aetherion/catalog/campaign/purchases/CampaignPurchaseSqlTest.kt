package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException

class CampaignPurchaseSqlTest {
    @Test
    fun `direct SQL cannot forge buyer seller price or initial version`() = withPurchaseCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        createPurchaseCampaign(storage, right)
        appendPurchase(storage)
        appendPurchase(storage, purchasedWeapon(image = purchaseImage(owner = "hero:p2")), 3, "GEAR")
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.configureSafety()
            invalidPurchaseProjections().forEach { values ->
                val error = assertThrows(SQLException::class.java) {
                    connection.createStatement().use {
                        it.executeUpdate(
                            "INSERT INTO campaign_weapon_purchases(version_pk,seller_object_pk,buyer_object_pk,price_cp) " +
                                "SELECT $values FROM campaign_purchase_trail p WHERE p.campaign_id='contract-campaign'",
                        )
                    }
                }
                assertTrue(error.message.orEmpty().contains("initial confirmed image"), error.message)
            }
        }
    }

    @Test
    fun `SQL cannot update delete or replace a purchase even with same values`() = withPurchaseCampaign { path, storage ->
        appendPurchase(storage)
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
            connection.configureSafety()
            listOf(
                "UPDATE campaign_weapon_purchases SET price_cp=201",
                "DELETE FROM campaign_weapon_purchases",
                "INSERT OR REPLACE INTO campaign_weapon_purchases SELECT * FROM campaign_weapon_purchases",
            ).forEach { sql ->
                assertThrows(SQLException::class.java) { connection.createStatement().use { it.executeUpdate(sql) } }
            }
            assertEquals("4", queryTestText(connection, "SELECT count(*) FROM pragma_table_info('campaign_weapon_purchases')"))
            assertEquals("3", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_list('campaign_weapon_purchases')"))
            assertEquals("200", queryTestText(connection, "SELECT price_cp FROM campaign_purchase_trail"))
        }
    }
}

private fun invalidPurchaseProjections() = listOf(
    "p.version_pk,p.seller_object_pk,p.buyer_object_pk,201",
    "p.version_pk,p.buyer_object_pk,p.buyer_object_pk,p.price_cp",
    "p.version_pk,p.seller_object_pk,(SELECT object_pk FROM campaign_objects WHERE game_pk=p.game_pk AND object_key='hero:p2'),p.price_cp",
    "p.version_pk,(SELECT object_pk FROM campaign_object_trail WHERE campaign_id='right' AND object_key='resident:opening'),p.buyer_object_pk,p.price_cp",
    "p.version_pk,p.seller_object_pk,(SELECT object_pk FROM campaign_object_trail WHERE campaign_id='right' AND object_key='hero:p1'),p.price_cp",
    "(SELECT max(version_pk) FROM campaign_object_versions WHERE object_pk=p.object_pk),p.seller_object_pk,p.buyer_object_pk,p.price_cp",
)
