package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ParleyMindDuelTest : ParleyMindFixture() {
    @Test
    fun exactDcSuccessSettlesOneAttemptWithoutHealingOrAnotherModelCall() {
        veteranBattle()
        val before = saved()
        val paused = pauseMind()
        assertPrivateWindow(paused)
        assertEquals(0, pool(paused, "ACTION"))
        assertEquals(1, pool(paused, "BONUS_ACTION"))
        assertEquals(1, pool(paused, "REACTION"))
        assertEquals(2, pool(paused, "SECOND_WIND"))
        assertEquals(before.base.story.history.size, saved().base.story.history.size)
        assertTrue(saved().parleys?.attempts.isNullOrEmpty())
        val calls = modelCalls.toList()
        val operation = cmd(CampaignVerb.TACTICAL_MIND, mapOf("use" to true))
        faces.add(6)
        val result = mind(true)
        assertEquals(mapOf("face" to 6, "total" to 15, "dc" to 15, "spent" to true), result["parleyMindResult"])
        assertEquals(1, pool(result, "SECOND_WIND"))
        assertEquals(before.actor().currentHp, saved().actor().currentHp)
        assertEquals(before.base.story.history.size + 1, saved().base.story.history.size)
        assertEquals(true, saved().parleys?.attempts?.single()?.agreed)
        assertTrue(result["answer"].toString().contains(agreement))
        assertFalse(result.toString().contains(refusal))
        assertEquals(false, section(result, "battle")["canAct"])
        assertEquals(false, section(result, "battle")["ended"])
        assertEquals(result, run(operation))
        assertEquals(result, run())
        assertEquals(result["parleyMindResult"], send(CampaignVerb.CONTINUE)["parleyMindResult"])
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun declineUsesOriginalFailureAndDoesNotRollOrSpendWind() {
        veteranBattle()
        pauseMind()
        val calls = modelCalls.toList()
        val operation = cmd(CampaignVerb.TACTICAL_MIND, mapOf("use" to false))
        faces.add(9)
        val result = mind(false)
        assertNull(result["parleyMind"])
        assertEquals(2, pool(result, "SECOND_WIND"))
        assertEquals(false, saved().parleys?.attempts?.single()?.agreed)
        assertTrue(result["answer"].toString().contains(refusal))
        assertFalse(result.toString().contains(agreement))
        assertEquals(listOf(10), section(result, "battle")["dice"])
        assertEquals(result, run(operation))
        assertEquals(listOf(9), faces.toList())
        assertEquals(calls, modelCalls)
        saved()
    }

    @Test
    fun secondFailureKeepsWindAndStartsTheApproachCooldownOnlyAfterChoice() {
        veteranBattle()
        val before = saved()
        pauseMind()
        assertTrue(saved().parleys?.attempts.isNullOrEmpty())
        val calls = modelCalls.toList()
        faces.add(5)
        val result = mind(true)
        assertEquals(mapOf("face" to 5, "total" to 14, "dc" to 15, "spent" to false), result["parleyMindResult"])
        assertEquals(2, pool(result, "SECOND_WIND"))
        val game = saved()
        assertEquals(before.base.story.history.size + 1, game.base.story.history.size)
        assertEquals(false, game.parleys?.attempts?.single()?.agreed)
        val offer = ParleyOffer(game.base.story.history.last().hero, ResidentKey.OPENING, false)
        val book = requireNotNull(game.parleys)
        assertEquals(1, book.failed(game.copy(minute = game.minute + 1439), offer).size)
        assertTrue(book.failed(game.copy(minute = game.minute + 1440), offer).isEmpty())
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
    }
}
