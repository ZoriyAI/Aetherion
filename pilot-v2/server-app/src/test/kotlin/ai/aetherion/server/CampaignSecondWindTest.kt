package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSecondWindTest : CampaignSecondWindFixture() {
    @Test
    fun fullHpUseSpendsImplicitPoolOnceAndResultSurvivesReloadContinueAndExactRetry() {
        launch()
        val before = saved()
        assertNull(storedWind())
        assertEquals(2, projectedWind()["left"])
        assertEquals(2, projectedWind()["maximum"])
        assertEquals(true, run()["canSecondWind"])
        val calls = modelCalls.toList()
        faces.add(10)
        val command = cmd(CampaignVerb.valueOf("SECOND_WIND"))
        val after = wind()
        assertEquals(before.actor().currentHp, saved().actor().currentHp)
        assertEquals(1, storedWind()?.left)
        assertEquals(10, saved().windResult?.face)
        assertEquals(0, saved().windResult?.healed)
        assertEquals(after, run(command))
        assertEquals(after, run())
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        assertHistoryRestores()
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(after["windResult"], continued["windResult"])
        assertEquals(1, projectedWind(continued)["left"])
        assertThrows(StorageFailure.Conflict::class.java) { run(command) }
        say("Осмотрю причал со стороны воды.")
        assertNull(saved().windResult)
        assertNull(run()["windResult"])
        assertEquals(1, storedWind()?.left)
        assertHistoryRestores()
    }

    @Test
    fun consecutiveNoncombatUsesNeedNoBonusActionResetAndDepletedPoolRejectsBeforeRolling() {
        launch()
        faces.addAll(listOf(2, 8, 9))
        wind()
        val exhausted = wind()
        assertEquals(0, storedWind()?.left)
        assertEquals(0, projectedWind(exhausted)["left"])
        assertFalse(exhausted.containsKey("canSecondWind"))
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        assertEquals(listOf(9), faces.toList())
        assertHistoryRestores()
    }

    @Test
    fun malformedOrPendingCommandsCannotSpendTheSharedPool() {
        launch()
        faces.add(7)
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"), mapOf("face" to 10))
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"), mapOf("target" to "p2"))
        assertRejected(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to true))
        beginCheck()
        assertFalse(run().containsKey("canSecondWind"))
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        send(CampaignVerb.CANCEL)
        reply = "SHORT"
        checking = false
        say("Передохну один час.")
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        send(CampaignVerb.CONFIRM)
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        send(CampaignVerb.REST_FINISH)
        assertEquals(true, run()["canSecondWind"])
        assertNull(storedWind())
        assertEquals(listOf(7), faces.toList())
        assertHistoryRestores()
    }

    @Test
    fun handoffConcealsResultsAndCannotRefillEitherHeroesPool() {
        launch()
        faces.add(4)
        wind()
        val hidden = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), hidden.keys)
        assertFalse(hidden.containsKey("windResult"))
        assertEquals(hidden, run())
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.SHEET, sheet)
        assertEquals(2, projectedWind()["left"])
        assertNull(storedWind())
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        who = "p1"
        send(CampaignVerb.REVEAL)
        assertEquals(1, projectedWind()["left"])
        assertEquals(1, storedWind()?.left)
        assertHistoryRestores()
    }

    @Test
    fun shortRestReturnsOneUseAndHitDieSpendDoesNotReturnAnother() {
        launch()
        faces.addAll(listOf(4, 6))
        wind()
        wind()
        reply = "SHORT"
        say("Отдыхаю час у причала.")
        send(CampaignVerb.CONFIRM)
        assertEquals(1, projectedWind()["left"])
        faces.add(5)
        send(CampaignVerb.REST_SPEND)
        assertEquals(1, projectedWind()["left"])
        send(CampaignVerb.REST_FINISH)
        faces.add(8)
        wind()
        assertEquals(0, storedWind()?.left)
        reply = "LONG"
        say("Отдыхаю восемь часов.")
        send(CampaignVerb.CONFIRM)
        completeLongRest()
        assertEquals(2, projectedWind()["left"])
        assertTrue(faces.isEmpty())
        assertHistoryRestores()
    }
}
