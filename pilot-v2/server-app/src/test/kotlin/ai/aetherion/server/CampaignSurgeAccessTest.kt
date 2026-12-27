package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class CampaignSurgeAccessTest : CampaignSurgeFixture() {
    @Test
    fun firstLevelFighterCannotActivateOrProjectAnExtra() {
        prepare(veteran = false)
        assertFalse("ACTION_SURGE" in legal())
        assertFalse(section(run(), "battle").containsKey("surgeAction"))
        assertNoStock()
        assertRejected()
    }

    @Test
    fun secondLevelBardCannotActivateFighterFeature() {
        prepare(bard = true)
        assertEquals(2, section(run(), "growth")["level"])
        assertFalse("ACTION_SURGE" in legal())
        assertNoStock()
        assertRejected()
    }

    @Test
    fun targetSuffixAdditionalKeysAndNonStringOrdersRejectBeforeAnySpend() {
        prepare()
        for (bad in listOf(
            mapOf("order" to "ACTION_SURGE:p2"),
            mapOf("order" to "ACTION_SURGE", "target" to "p1"),
            mapOf("order" to "ACTION_SURGE", "face" to 20),
            mapOf("order" to listOf("ACTION_SURGE")),
            mapOf("order" to true),
        )) {
            assertRejected(bad)
            assertEquals(1, stock()["left"])
            assertEquals(1, projected("ACTION")["left"])
        }
        saved()
    }

    private fun assertNoStock() {
        val resources = section(run(), "runtime")["resources"] as List<*>
        assertFalse(resources.any { (it as Map<*, *>)["pool"] == "ACTION_SURGE" })
        assertEquals(null, storedStock())
    }
}
