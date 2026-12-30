package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ParleyMindBoundaryTest : ParleyMindFixture() {
    @Test
    fun confirmReplayReloadAndContinuePreserveTheSamePrivateDecisionWithoutAnotherRoll() {
        veteranBattle()
        say(request)
        val operation = cmd(CampaignVerb.CONFIRM)
        faces.add(10)
        val paused = send(CampaignVerb.CONFIRM)
        assertPrivateWindow(paused)
        val calls = modelCalls.toList()
        val before = saved()
        faces.add(8)
        assertEquals(paused, run(operation))
        assertEquals(paused, run())
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(paused["parleyMind"], continued["parleyMind"])
        assertEquals(before.base.story.history, saved().base.story.history)
        assertEquals(before.parleys, saved().parleys)
        assertEquals(calls, modelCalls)
        assertEquals(listOf(8), faces.toList())
        assertPrivateWindow(run())
    }

    @Test
    fun onlyBooleanMindChoiceOrContinueCanResolveTheWindow() {
        veteranBattle()
        pauseMind()
        faces.add(6)
        val malformed = listOf(
            emptyMap<String, Any?>(),
            mapOf("use" to "true"),
            mapOf("use" to 1),
            mapOf("use" to null),
            mapOf("use" to true, "face" to 10),
            mapOf("use" to true, "onAgreement" to "Подмена"),
        )
        malformed.forEach { assertRejected(CampaignVerb.TACTICAL_MIND, it) }
        assertRejected(CampaignVerb.CONFIRM)
        assertRejected(CampaignVerb.CANCEL)
        assertRejected(CampaignVerb.ROLL)
        assertRejected(CampaignVerb.SECOND_WIND)
        assertRejected(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        assertRejected(CampaignVerb.BATTLE, mapOf("order" to "INFLUENCE_MIND"))
        assertRejected(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertRejected(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.FREE, null, request)))
        assertRejected(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(listOf(6), faces.toList())
        assertPrivateWindow(run())
    }

    @Test
    fun directRefusalAndWillingReceptionNeverOfferMindOrRollAnyDie() {
        veteranBattle()
        readiness = "UNWILLING"
        say(request)
        val refused = send(CampaignVerb.CONFIRM)
        assertFalse(refused.containsKey("parleyMind"))
        assertEquals(emptyList<Int>(), section(refused, "battle")["dice"])
        assertEquals(2, pool(refused, "SECOND_WIND"))
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        npc("END_TURN")
        readiness = "WILLING"
        action = "PARLEY:resident:opening"
        say(request)
        val willing = send(CampaignVerb.CONFIRM)
        assertFalse(willing.containsKey("parleyMind"))
        assertEquals(emptyList<Int>(), section(willing, "battle")["dice"])
        assertEquals(2, pool(willing, "SECOND_WIND"))
        assertTrue(faces.isEmpty())
        assertEquals(2, saved().parleys?.attempts?.size)
    }
}
