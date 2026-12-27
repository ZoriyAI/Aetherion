package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignVersatileReactionTest : CampaignVersatileFixture() {
    @Test
    fun pendingOpportunityAttackReopensAndCriticalTwoHandsInterruptsMovementExactlyOnce() {
        equip()
        val pause = opportunity()
        assertTrue(listOf("ACCEPT_WEAPON", "ACCEPT_WEAPON_2H").all { it in legal(pause) })
        assertEquals(pause, run())
        val input = mapOf("accept" to true, "weapon" to true, "twoHands" to true)
        val command = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(20, 1, 9))
        val result = send(CampaignVerb.REACT, input)
        assertEquals(13, battle(result)["damage"])
        assertEquals(listOf(20, 1, 9), battle(result)["dice"])
        assertEquals(5, battle(result)["distance"])
        assertEquals("NPC_DOWN", battle(result)["outcome"])
        assertEquals(false, battle(result)["reaction"])
        assertEquals(listOf(20, 10, 10), rollSides("ACCEPT_WEAPON_2H"))
        val resources = trialJson.readTree(payload()).required("actors").required("p1").required("resources")
        assertEquals(0, resources.single { it.path("pool").textValue() == "REACTION" }.path("left").intValue())
        assertEquals(1, resources.single { it.path("pool").textValue() == "ACTION" }.path("left").intValue())
        val saved = payload()
        assertTrue(faces.isEmpty())
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertEquals(saved, payload())
        assertThrows(StorageFailure.Conflict::class.java) {
            run(command.copy(input = trialJson.valueToTree(mapOf("accept" to false))))
        }
        assertEquals(saved, payload())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun oldWeaponReactionWithoutGripStillRollsD8AndRestoresExactly() {
        equip()
        opportunity()
        val input = mapOf("accept" to true, "weapon" to true)
        val command = cmd(CampaignVerb.REACT, input)
        faces.addAll(listOf(12, 8))
        val result = send(CampaignVerb.REACT, input)
        assertEquals(11, battle(result)["damage"])
        assertEquals(listOf(20, 8), rollSides("ACCEPT_WEAPON"))
        assertEquals(result, run(command))
        assertEquals(result, run())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun forgedReactionFieldsCannotChooseDamageOrSpendAnOfferedWindow() {
        equip()
        opportunity()
        faces.addAll(listOf(12, 10))
        val valid = mapOf("accept" to true, "weapon" to true, "twoHands" to true)
        val forged = listOf(
            mapOf("accept" to true, "twoHands" to true),
            valid + ("accept" to false),
            valid + ("weapon" to false),
            valid + ("twoHands" to "true"),
            valid + ("twoHands" to 1),
            valid + ("damage" to 99),
            valid + ("dice" to "99d20"),
            valid + ("order" to "ACCEPT_WEAPON_2H"),
        )
        forged.forEach { reject(CampaignVerb.REACT, it) }
        reject(CampaignVerb.BATTLE, mapOf("order" to "WEAPON_2H"))
        val result = send(CampaignVerb.REACT, valid)
        assertEquals(13, battle(result)["damage"])
        assertEquals(listOf(20, 10), rollSides("ACCEPT_WEAPON_2H"))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun heroWeaponCannotBeChosenWhenNpcIsTheReactingActor() {
        equip()
        begin()
        val pause = send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        assertEquals("npc", battle(pause)["next"])
        assertFalse("ACCEPT_WEAPON_2H" in legal(pause))
        faces.addAll(listOf(12, 10))
        reject(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true, "twoHands" to true))
    }

    private fun opportunity(): Map<String, Any?> {
        begin(1, 20)
        return send(CampaignVerb.NPC_STEP).also {
            assertEquals(true, battle(it)["reaction"])
            assertEquals("p1", battle(it)["next"])
        }
    }
}
