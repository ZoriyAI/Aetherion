package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Three seats, one real stabilization, and an independent test of overlapping deadlines. */
internal class PartyStableRecoveryTest : CombatStabilizationFixture() {
    private fun help() {
        importDyingParty(true)
        faces.addAll(listOf(9, 2))
        val view = run(cmd(CampaignVerb.BATTLE, mapOf("order" to stabilize)), imported)
        assertEquals(true, view["canWaitForRecovery"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun waitAfterGroupEncounterPersistsThroughReplayAndDoesNotRestAllies() {
        help()
        val before = stored()
        val wait = cmd(CampaignVerb.WAIT_FOR_RECOVERY).copy(operation = "e".repeat(32), expected = before.base.revision)
        val view = run(wait, imported)
        val after = stored()
        assertEquals(1, after.actors.getValue(target).currentHp)
        assertEquals(before.actors - target, after.actors - target)
        assertEquals(before.minute + 120, after.minute)
        assertEquals(view, run(wait, imported))
        assertEquals(view, run(id = imported))
        useStore { assertEquals(after, CampaignChronicle.restore(it.history(imported, -1, after.base.revision))) }
    }

    @Test
    fun tiesRecoverTogetherAndOrdinaryElapsedTimePaysRemainingDeadline() {
        help()
        val before = stored()
        val fallen = before.actors.getValue(target)
        val group = before.copy(actors = before.actors.mapValues { (seat, _) -> fallen.copy(hero = seat) })
        val noDice = DicePort { error("Repeated d4") }
        withParty { engine, _, _ ->
            val first = group.settleRecovery(CampaignVerb.WAIT_FOR_RECOVERY, engine, DicePort { 1 })
            assertEquals(RecoveryWait(60, 2), first.recovery?.waited)
            assertEquals(before.recovery?.deadlines, first.recovery?.deadlines)
            assertTrue(first.actors.getValue(target).death.stable)
            val early = first.copy(minute = first.minute + 59).settleRecovery(CampaignVerb.SPEAK, engine, noDice)
            assertEquals(0, early.actors.getValue(target).currentHp)
            val due = early.copy(minute = early.minute + 1).settleRecovery(CampaignVerb.SPEAK, engine, noDice)
            assertFalse(due.actors.getValue(target).death.stable)
            assertTrue(due.actors.values.all { it.currentHp == 1 })
            assertNull(due.recovery)
        }
    }
}
