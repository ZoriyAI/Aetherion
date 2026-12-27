package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignTacticalMindBoundaryTest : CampaignSecondWindFixture() {
    @Test
    fun pendingDecisionRejectsOtherActionsAndRequiresExactlyOneBooleanUseField() {
        launchVeteran()
        beginCheck()
        faces.add(3)
        send(CampaignVerb.ROLL)
        faces.add(7)
        val verb = CampaignVerb.valueOf("TACTICAL_MIND")
        val malformed = listOf(
            emptyMap<String, Any?>(),
            mapOf("use" to "true"),
            mapOf("use" to 1),
            mapOf("use" to null),
            mapOf("use" to true, "face" to 10),
        )
        malformed.forEach { assertRejected(verb, it) }
        assertRejected(CampaignVerb.ROLL)
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        assertRejected(CampaignVerb.CANCEL)
        assertRejected(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertRejected(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        val line = HeroLine(who, MoveKind.FREE, null, "Попробую иначе.")
        assertRejected(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line))
        assertNotNull(saved().tacticalMind)
        assertEquals(listOf(7), faces.toList())
        mind(false)
        assertHistoryRestores()
    }

    @Test
    fun naturalSuccessFirstLevelAndDepletedPoolResolveWithoutOpeningTacticalMind() {
        launch()
        beginCheck()
        faces.add(3)
        send(CampaignVerb.ROLL)
        assertNull(saved().tacticalMind)
        assertFalse(requireNotNull(saved().base.lastRoll).success)
        checking = false
        say("Подниму сигнальный флаг у причала.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        beginCheck()
        faces.add(10)
        send(CampaignVerb.ROLL)
        assertNull(saved().tacticalMind)
        assertTrue(requireNotNull(saved().base.lastRoll).success)
        assertNull(storedWind())
        faces.addAll(listOf(1, 2))
        wind()
        wind()
        beginCheck()
        faces.add(3)
        send(CampaignVerb.ROLL)
        assertNull(saved().tacticalMind)
        assertFalse(requireNotNull(saved().base.lastRoll).success)
        assertEquals(0, storedWind()?.left)
        assertRejected(CampaignVerb.valueOf("TACTICAL_MIND"), mapOf("use" to true))
        assertHistoryRestores()
    }

    @Test
    fun advancingDoesNotRefillAnAlreadySpentSecondWindPool() {
        launch()
        faces.add(6)
        wind()
        assertEquals(1, storedWind()?.left)
        say("Подниму сигнальный флаг у причала.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(1, storedWind()?.left)
        assertEquals(1, projectedWind()["left"])
        assertHistoryRestores()
    }

    @Test
    fun failedBoostKeepsSpentPoolAndLaterSuccessUsesItsLastRemainingCharge() {
        launchVeteran()
        faces.add(6)
        wind()
        beginCheck()
        faces.addAll(listOf(3, 1))
        send(CampaignVerb.ROLL)
        mind(true)
        assertEquals(false, saved().mindResult?.spent)
        assertEquals(1, storedWind()?.left)
        beginCheck()
        faces.addAll(listOf(3, 7))
        send(CampaignVerb.ROLL)
        mind(true)
        assertEquals(true, saved().mindResult?.spent)
        assertEquals(0, storedWind()?.left)
        assertTrue(faces.isEmpty())
        assertHistoryRestores()
    }
}
