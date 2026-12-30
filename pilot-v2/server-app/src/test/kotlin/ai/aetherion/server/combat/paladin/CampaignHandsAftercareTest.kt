package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** Keeps persisted aftercare subordinate to the core recovery rule without rewriting a historical battle. */
internal class CampaignHandsAftercareTest : CampaignSecondWindFixture() {
    private val key = ResidentKey.OPENING
    private val wounded = CampaignResident(key.instance, 7, 10)

    @Test
    fun replayAppliesTheRecordedChangeOnceAndPreservesTheOriginalImage() {
        launch()
        val session = saved().copy(aftercare = mapOf(key to 2))
        val expected = CampaignResident(key.instance, 9, 10)
        assertEquals(expected, session.afterTreatment(key, wounded, finished = true))
        assertEquals(expected, session.afterTreatment(key, wounded, finished = true))
        assertEquals(7, wounded.hp)
        assertEquals(mapOf(key to 2), session.aftercare)
    }

    @Test
    fun exactMissingHealthIsRecoveredButAnExcessReceiptIsRejected() {
        launch()
        val session = saved().copy(aftercare = mapOf(key to 3))
        assertEquals(CampaignResident(key.instance, 10, 10), session.afterTreatment(key, wounded, finished = true))
        assertThrows(IllegalArgumentException::class.java) {
            session.copy(aftercare = mapOf(key to 4)).afterTreatment(key, wounded, finished = true)
        }
    }

    @Test
    fun unfinishedBattleAndNonpositiveReceiptsCannotChangeHealth() {
        launch()
        val session = saved().copy(aftercare = mapOf(key to 1))
        assertThrows(IllegalArgumentException::class.java) { session.afterTreatment(key, wounded, finished = false) }
        listOf(0, -1).forEach { amount ->
            assertThrows(IllegalArgumentException::class.java) {
                session.copy(aftercare = mapOf(key to amount)).afterTreatment(key, wounded, finished = true)
            }
        }
        assertThrows(IllegalArgumentException::class.java) {
            session.afterTreatment(key, CampaignResident(key.instance, 0, 10), finished = true)
        }
    }

    @Test
    fun absentReceiptLeavesTheHistoricalHealthUnchanged() {
        launch()
        assertEquals(wounded, saved().afterTreatment(key, wounded, finished = false))
    }
}
