package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignTacticalMindSuccessTest : CampaignSecondWindFixture() {
    @Test
    fun failedCheckWaitsForDecisionThenAppendsOneD10AndSpendsOnlyOnSuccess() {
        launchVeteran()
        val planned = beginCheck()
        faces.add(3)
        val roll = cmd(CampaignVerb.ROLL)
        val paused = send(CampaignVerb.ROLL)
        assertWaiting(planned, paused)
        assertEquals(paused, run(roll))
        assertEquals(paused, run())
        assertHistoryRestores()
        val window = saved().tacticalMind
        send(CampaignVerb.CONTINUE)
        assertEquals(window, saved().tacticalMind)
        assertEquals(planned.base.story.history.size, saved().base.story.history.size)
        val calls = modelCalls.toList()
        val command = cmd(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to true))
        faces.add(7)
        val result = mind(true)
        assertSuccess(planned)
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        assertHistoryRestores()
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(result["mindResult"], continued["mindResult"])
        assertThrows(StorageFailure.Conflict::class.java) { run(command) }
        checking = false
        say("Посмотрю на открытый проход.")
        assertNull(saved().mindResult)
        assertNull(run()["mindResult"])
        assertHistoryRestores()
    }

    private fun assertWaiting(planned: CampaignSessionV2, view: Map<String, Any?>) {
        val waiting = saved()
        val window = requireNotNull(waiting.tacticalMind)
        assertEquals(3, window.roll)
        assertEquals(listOf(3), window.dice)
        assertEquals(3, window.total)
        assertEquals(planned.base.pending, waiting.base.pending)
        assertEquals(planned.base.plan, waiting.base.plan)
        assertEquals(planned.base.story.history.size, waiting.base.story.history.size)
        assertNull(waiting.base.lastRoll)
        assertNull(storedWind())
        assertEquals(2, projectedWind(view)["left"])
    }

    private fun assertSuccess(planned: CampaignSessionV2) {
        val after = saved()
        val last = requireNotNull(after.base.lastRoll)
        assertEquals(3, last.roll)
        assertEquals(listOf(3, 7), last.dice)
        assertEquals(10, last.total)
        assertTrue(last.success)
        assertEquals(planned.base.plan?.onSuccess, last.outcome)
        assertEquals(planned.base.story.history.size + 1, after.base.story.history.size)
        assertEquals(planned.base.pending, after.base.story.history.last().hero)
        assertNull(after.base.pending)
        assertNull(after.base.plan)
        assertNull(after.tacticalMind)
        assertEquals(7, after.mindResult?.face)
        assertEquals(true, after.mindResult?.spent)
        assertEquals(1, storedWind()?.left)
        assertEquals(planned.actor().currentHp, after.actor().currentHp)
    }
}
