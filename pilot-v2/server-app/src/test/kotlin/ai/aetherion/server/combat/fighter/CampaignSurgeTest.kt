package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSurgeTest : CampaignSurgeFixture() {
    /** Повышение через [ClassResourceProgression] записывает новый запас до его первого расхода в бою. */
    @Test
    fun explicitSurgeBeforeOrdinaryActionUsesTheExtraFirstAndReplaysWithoutDice() {
        prepare()
        assertEquals(RuntimePool(Pool.ACTION_SURGE, 1, 1), storedStock(), "Advancement records the newly granted stock")
        assertEquals(mapOf("pool" to "ACTION_SURGE", "maximum" to 1, "left" to 1), stock())
        assertTrue("ACTION_SURGE" in legal())
        assertFalse(section(run(), "battle").containsKey("surgeAction"))
        val initialOrder = (section(run(), "runtime")["resources"] as List<*>).map { (it as Map<*, *>)["pool"] }
        val before = saved().actor()
        val calls = modelCalls.toList()
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "ACTION_SURGE"))
        val surged = order("ACTION_SURGE")
        assertEquals(0, stock(surged)["left"])
        assertEquals(initialOrder, (section(surged, "runtime")["resources"] as List<*>).map { (it as Map<*, *>)["pool"] })
        assertEquals(0, storedStock()?.left)
        assertEquals(true, section(surged, "battle")["surgeAction"])
        assertEquals(1, projected("ACTION", surged)["left"])
        assertEquals(1, projected("BONUS_ACTION", surged)["left"])
        assertEquals(1, projected("REACTION", surged)["left"])
        assertEquals(before.currentHp, saved().actor().currentHp)
        assertEquals(before.movementLeft, saved().actor().movementLeft)
        assertEquals(calls, modelCalls)
        assertEquals(surged, run(command))
        assertEquals(surged, run())
        assertRejected()
        val first = order("DISENGAGE")
        assertEquals(1, projected("ACTION", first)["left"], "Eligible non-Magic action consumes Surge first")
        assertFalse(section(first, "battle").containsKey("surgeAction"))
        val second = order("DODGE")
        assertEquals(0, projected("ACTION", second)["left"])
        assertFalse("DISENGAGE" in legal(second))
        assertRejected(mapOf("order" to "DISENGAGE"))
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun surgeAfterRegularActionAllowsOneMoreActionButNewTurnDoesNotRestoreItsStock() {
        prepare()
        order("DISENGAGE")
        assertEquals(0, projected("ACTION")["left"])
        assertTrue("ACTION_SURGE" in legal())
        val surged = order("ACTION_SURGE")
        assertEquals(0, projected("ACTION", surged)["left"])
        assertEquals(true, section(surged, "battle")["surgeAction"])
        assertTrue("DODGE" in legal(surged))
        order("DODGE")
        order("END_TURN")
        assertFalse(section(run(), "battle").containsKey("surgeAction"))
        npc("END_TURN")
        assertEquals(1, projected("ACTION")["left"])
        assertEquals(0, stock()["left"])
        assertFalse("ACTION_SURGE" in legal())
        assertRejected()
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun opportunityPauseConcealsSurgeThenRestoresTheSameExtraAfterDecision() {
        prepare()
        order("ACTION_SURGE")
        val paused = order("RETREAT")
        assertEquals(true, section(paused, "battle")["reaction"])
        assertFalse(section(paused, "battle").containsKey("surgeAction"))
        assertFalse("ACTION_SURGE" in legal(paused))
        assertRejected()
        assertEquals(paused, run())
        val resumed = npc("DECLINE")
        assertEquals(false, section(resumed, "battle")["reaction"])
        assertEquals(true, section(resumed, "battle")["surgeAction"])
        assertEquals(0, stock(resumed)["left"])
        order("DISENGAGE")
        assertEquals(1, projected("ACTION")["left"])
        assertTrue(faces.isEmpty())
        saved()
    }

    @Test
    fun unusedExtraExpiresAtEndTurnAndShortRestRestoresOneUseExactlyOnce() {
        prepare()
        order("ACTION_SURGE")
        order("END_TURN")
        npc("END_TURN")
        assertFalse(section(run(), "battle").containsKey("surgeAction"))
        assertEquals(0, stock()["left"])
        order("END_TURN")
        npc("TRUCE")
        assertFalse(section(run(), "battle").containsKey("surgeAction"))
        resting = true
        say("Отдыхаю один час у причала.")
        assertEquals(0, stock()["left"])
        val command = cmd(CampaignVerb.CONFIRM)
        val rested = send(CampaignVerb.CONFIRM)
        assertEquals(1, stock(rested)["left"])
        assertEquals(rested, run(command))
        assertEquals(rested, run())
        send(CampaignVerb.REST_FINISH)
        assertEquals(1, stock()["left"])
        resting = false
        beginBattle()
        order("ACTION_SURGE")
        assertEquals(0, stock()["left"])
        assertRejected()
        assertTrue(faces.isEmpty())
        saved()
    }
}
