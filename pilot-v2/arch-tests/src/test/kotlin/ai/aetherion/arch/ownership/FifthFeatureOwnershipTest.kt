package ai.aetherion.arch

import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Feature offers, payments and resumed grants must keep the same executable class-rule owner. */
internal class FifthFeatureOwnershipTest {
    @Test
    fun fontOfferPaymentAndRetainedDieValidationDelegateToTheBardicRule() {
        val classes = ClassFileImporter().importPackages("ai.aetherion.server", "ai.aetherion.rules")
        val required = listOf(
            "ai.aetherion.server.CampaignFontOfInspirationKt" to "recoverySlots",
            "ai.aetherion.server.CampaignFontOfInspirationKt" to "recoverWithSlot",
            "ai.aetherion.server.CampaignBattleFontKt" to "recoverySlots",
            "ai.aetherion.server.CampaignBattleFontKt" to "recoverWithSlot",
            "ai.aetherion.server.CampaignBardicKt" to "supportsGrantedDie",
        )
        for ((caller, method) in required) {
            val calls = classes.get(caller).methodCallsFromSelf
            assertTrue(
                calls.any {
                    it.target.owner.name == "ai.aetherion.rules.BardicInspiration" && it.target.name.substringBefore('-') == method
                },
                "$caller must delegate $method to BardicInspiration",
            )
        }
    }

    @Test
    fun duelAndPartyCaptureSpeedThroughTheSameInitiativeOwner() {
        val classes = ClassFileImporter().importPackages("ai.aetherion.server")
        for (caller in listOf("ai.aetherion.server.CampaignBattle", "ai.aetherion.server.MonkMovementKt")) {
            val calls = classes.get(caller).methodCallsFromSelf
            assertTrue(
                calls.any {
                    it.target.owner.name == "ai.aetherion.server.MonkMovementKt" && it.target.name == "openingSpeed"
                },
                "$caller must delegate initiative speed to the shared rule",
            )
        }
    }
}
