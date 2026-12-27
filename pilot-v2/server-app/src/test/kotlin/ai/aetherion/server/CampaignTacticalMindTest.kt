package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

internal class CampaignTacticalMindTest : CampaignSecondWindFixture() {
    @Test
    fun unsuccessfulExtraDieCostsNothingAndStillSettlesExactlyOneFailure() {
        launchVeteran()
        val before = beginCheck(20)
        faces.addAll(listOf(3, 10))
        send(CampaignVerb.ROLL)
        val after = mind(true)
        val saved = saved()
        val roll = requireNotNull(saved.base.lastRoll)
        assertEquals(listOf(3, 10), roll.dice)
        assertEquals(13, roll.total)
        assertFalse(roll.success)
        assertEquals(before.base.plan?.onFailure, roll.outcome)
        assertEquals(10, saved.mindResult?.face)
        assertEquals(false, saved.mindResult?.spent)
        assertNull(storedWind())
        assertEquals(2, projectedWind(after)["left"])
        assertEquals(before.actor(), saved.actor())
        assertEquals(before.base.story.history.size + 1, saved.base.story.history.size)
        assertNull(saved.tacticalMind)
        assertRejected(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to true))
        assertHistoryRestores()
    }

    @Test
    fun declineKeepsOriginalDiceFailureAndPoolWithoutCallingTheGmOrRolling() {
        launchVeteran()
        val before = beginCheck()
        faces.add(3)
        send(CampaignVerb.ROLL)
        faces.add(9)
        val calls = modelCalls.toList()
        val command = cmd(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to false))
        val declined = mind(false)
        assertEquals(listOf(3), saved().base.lastRoll?.dice)
        assertEquals(3, saved().base.lastRoll?.total)
        assertEquals(false, saved().base.lastRoll?.success)
        assertEquals(before.base.plan?.onFailure, saved().base.lastRoll?.outcome)
        assertEquals(before.base.story.history.size + 1, saved().base.story.history.size)
        assertNull(saved().tacticalMind)
        assertNull(storedWind())
        assertEquals(2, projectedWind(declined)["left"])
        assertEquals(declined, run(command))
        assertEquals(listOf(9), faces.toList())
        assertEquals(calls, modelCalls)
        assertHistoryRestores()
    }
}
