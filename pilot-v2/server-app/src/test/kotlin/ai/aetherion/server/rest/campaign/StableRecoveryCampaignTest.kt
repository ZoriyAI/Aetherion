package ai.aetherion.server

import ai.aetherion.rules.Condition
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Regression for explicit stable-zero-HP waiting, real clock advancement and persisted command idempotency. */
internal class StableRecoveryCampaignTest : StableRecoveryCampaignFixture() {
    @Test
    fun stableDuelOffersExplicitWaitAndContinueOrRestartDoesNotHealOrReroll() {
        val stable = stabilizedDuel()
        assertEquals(listOf(20, 20, 20, 20, 20, 20, 4), thrown)
        assertEquals(true, stable["canWaitForRecovery"])
        assertNull(stable["recoveryWait"])
        val before = storedRecovery()
        assertTrue(Condition.UNCONSCIOUS in before.actor().conditions)
        assertNoRecoveryInternals(stable)
        assertEquals(stable, recoveryRun())
        repeat(2) {
            val command = cmd(CampaignVerb.CONTINUE)
            val continued = recoverySend(CampaignVerb.CONTINUE)
            assertEquals(continued, recoveryRun(command))
            assertEquals(continued, recoveryRun())
            assertEquals(before.minute, storedRecovery().minute)
            assertEquals(before.actor(), storedRecovery().actor())
            assertEquals(true, continued["canWaitForRecovery"])
        }
        assertEquals(7, thrown.size)
        assertTrue(faces.isEmpty())
        assertRecoveryHistory()
    }

    @Test
    fun emptyWaitAdvancesExactlyToDueMinuteRestoresOneHpAndReplaysWithoutExtraDice() {
        stabilizedDuel()
        val before = storedRecovery()
        val command = cmd(CampaignVerb.WAIT_FOR_RECOVERY)
        val recovered = recoverySend(CampaignVerb.WAIT_FOR_RECOVERY)
        val after = storedRecovery()
        assertEquals(before.minute + 120L, after.minute)
        assertEquals(after.minute, recovered["minute"])
        assertEquals(1, after.actor().currentHp)
        assertFalse(after.actor().death.stable)
        assertFalse(Condition.UNCONSCIOUS in after.actor().conditions)
        assertTrue(Condition.PRONE in after.actor().conditions)
        assertEquals(mapOf("minutes" to 120, "count" to 1), recovered["recoveryWait"])
        assertFalse(recovered["canWaitForRecovery"] == true)
        assertNoRecoveryInternals(recovered)
        assertEquals(recovered, recoveryRun(command))
        assertEquals(recovered, recoveryRun())
        val continued = recoverySend(CampaignVerb.CONTINUE)
        assertEquals(after.minute, continued["minute"])
        assertEquals(after.actor(), storedRecovery().actor())
        assertEquals(7, thrown.size)
        assertTrue(faces.isEmpty())
        assertRecoveryHistory()
    }

    @Test
    fun malformedWaitCannotChooseTimeHpOrTargetAndLeavesReceiptClockAndDiceUnchanged() {
        val stable = stabilizedDuel()
        val before = storedRecovery()
        listOf(mapOf("minutes" to 1), mapOf("hours" to 4), mapOf("hp" to 99), mapOf("target" to "p2"))
            .forEach { input ->
                assertThrows(IllegalArgumentException::class.java) { recoveryRun(cmd(CampaignVerb.WAIT_FOR_RECOVERY, input)) }
                assertEquals(before, storedRecovery())
                assertEquals(stable, recoveryRun())
            }
        assertEquals(7, thrown.size)
        assertRecoveryHistory()
    }

    @Test
    fun waitingDuringActiveDuelRejectsWithoutDrawingTheQueuedAttackOrChangingState() {
        val active = injuredDuel()
        val before = storedRecovery()
        assertFalse(active["canWaitForRecovery"] == true)
        assertThrows(IllegalArgumentException::class.java) { recoveryRun(cmd(CampaignVerb.WAIT_FOR_RECOVERY)) }
        assertEquals(before, storedRecovery())
        assertEquals(active, recoveryRun())
        assertEquals(listOf(20, 20), thrown)
        assertRecoveryHistory()
    }
}
