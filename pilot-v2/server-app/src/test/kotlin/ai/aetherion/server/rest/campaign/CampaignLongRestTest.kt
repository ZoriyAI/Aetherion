package ai.aetherion.server

import ai.aetherion.rules.LongRestInterruption
import ai.aetherion.rules.LongRestPhase
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignLongRestTest : CampaignRuntimeFixture() {
    @Test
    fun progressSurvivesReopenAndOnlyFinishRecovers() {
        launch()
        reply = "LONG"
        say("Сплю")
        val started = send(CampaignVerb.CONFIRM)
        assertEquals(0L, started["minute"])
        assertEquals("RESTING", (started["rest"] as Map<*, *>)["phase"])
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REST_FINISH) }
        val step = cmd(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        val light = send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        assertEquals(60L, light["minute"])
        assertEquals(light, run(step))
        assertEquals(light, run())
        send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY", "untilComplete" to true))
        }
        val ready = send(CampaignVerb.REST_STEP, mapOf("activity" to "SLEEP", "untilComplete" to true))
        assertEquals(480L, ready["minute"])
        assertTrue((ready["rest"] as Map<*, *>)["canFinish"] as Boolean)
        assertNull((ready["runtime"] as Map<*, *>)["lastLongRest"])
        assertEquals(ready, run())
        val finish = cmd(CampaignVerb.REST_FINISH)
        val ended = send(CampaignVerb.REST_FINISH)
        assertNull(ended["rest"])
        assertEquals(480L, (ended["runtime"] as Map<*, *>)["lastLongRest"])
        assertEquals(ended, run(finish))
        assertEquals(ended, run())
    }

    @Test
    fun mixedLightActivityAndSleepSurviveProcessReopen() {
        launch()
        reply = "LONG"
        say("Отдыхаю")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        val stopped = send(CampaignVerb.REST_STOP)
        assertEquals(120L, stopped["minute"])
        say("Продолжаю отдых")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        val secondLightHour = send(CampaignVerb.REST_STEP, mapOf("activity" to "LIGHT_ACTIVITY"))
        assertEquals(secondLightHour, run())
        val sleep = cmd(CampaignVerb.REST_STEP, mapOf("activity" to "SLEEP"))
        val sleeping = send(CampaignVerb.REST_STEP, mapOf("activity" to "SLEEP"))
        assertEquals(300L, sleeping["minute"])
        assertEquals(sleeping, run(sleep))
        assertEquals(sleeping, run())
    }

    @Test
    fun stoppingKeepsElapsedTimeAndDoesNotGrantRecovery() {
        launch()
        reply = "LONG"
        say("Сплю")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_STEP, mapOf("activity" to "SLEEP"))
        val stopped = send(CampaignVerb.REST_STOP)
        assertEquals(60L, stopped["minute"])
        assertNull(stopped["rest"])
        assertNull((stopped["runtime"] as Map<*, *>)["lastLongRest"])
        assertEquals(stopped, run())
    }

    @Test
    fun trustedInterruptionJournalReplaysWithoutFreshRolls() {
        val sheet = sheet.build(group.heroes.first())
        val initial = ActorRuntimeState.fresh(sheet).copy(currentHp = 2)
        val steps = listOf(
            LongRestStep(LongRestStepKind.LIGHT_ACTIVITY, 60, null, null),
            LongRestStep(LongRestStepKind.INTERRUPT, 60, LongRestInterruption.DAMAGE, null),
            LongRestStep(LongRestStepKind.SPEND, 10, null, 5),
            LongRestStep(LongRestStepKind.RESUME, 60, null, null),
            LongRestStep(LongRestStepKind.SLEEP_UNTIL_COMPLETE, 480, null, null),
        )
        val journal = LongRestWindow(0, initial, steps)
        val decoded = trialJson.readValue(trialJson.writeValueAsString(journal), LongRestWindow::class.java)
        val rest = decoded.replay(sheet)
        assertEquals(LongRestPhase.RESTING, rest.progress.phase)
        assertEquals(540L, rest.progress.now.value)
        assertEquals(1, rest.progress.interruptions)
        assertTrue(rest.progress.canFinish)
        assertFalse(rest.availableHitDice.isNotEmpty())
    }
}
