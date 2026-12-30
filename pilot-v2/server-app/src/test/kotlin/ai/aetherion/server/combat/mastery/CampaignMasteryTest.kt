package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMasteryTest : CampaignPackFixture() {
    private val blade = "weapon:longsword"

    private fun training(vararg kinds: String): ObjectNode {
        val built = trialJson.valueToTree<ObjectNode>(sheet.copy(strength = 10)).put("weapon", blade).put("weaponAbility", "STR")
        built.putArray("masteries").also { list -> kinds.forEach { list.add(it) } }
        return built
    }

    private fun open() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
    }

    private fun duel(heroFirst: Boolean): Map<*, *> {
        say("Вызываю Дину на поединок.")
        faces.addAll(if (heroFirst) listOf(18, 1) else listOf(1, 18))
        val result = send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertNull(result["pack"])
        return result["battle"] as Map<*, *>
    }

    @Test
    fun invalidTrainingNeverCreatesASheetAndSelectionIsSeparateFromProficiency() {
        open()
        val start = run()
        val options = start["training"] as Map<*, *>
        assertEquals(3, options["limit"])
        assertEquals(19, (options["options"] as List<*>).size)
        listOf(training(blade, blade), training(blade, "weapon:rapier", "weapon:club", "weapon:mace"), training("spell:cure-wounds"))
            .forEach { bad ->
                assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, bad) }
                assertEquals(start, run())
            }
        send(CampaignVerb.SHEET, training("weapon:club"))
        val legal = duel(true)["legal"] as List<*>
        assertTrue("WEAPON:resident:opening" in legal)
        assertFalse("SAP:resident:opening" in legal)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun sapSurvivesNewEveningIsConsumedOnceAndReplayKeepsTheOldWeaponAfterStowing() {
        open()
        send(CampaignVerb.SHEET, training(blade))
        val instance = saved().equipped.getValue("p1").instanceId
        assertTrue("SAP:resident:opening" in (duel(true)["legal"] as List<*>))
        faces.addAll(listOf(16, 1))
        val sap = send(CampaignVerb.BATTLE, mapOf("order" to "SAP:resident:opening"))
        assertEquals(1, ((sap["battle"] as Map<*, *>)["effects"] as List<*>).size)
        assertEquals(sap, run())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val continued = send(CampaignVerb.CONTINUE)
        assertEquals(continued, run())
        faces.addAll(listOf(19, 1))
        val counter = npc("STRIKE:p1")["battle"] as Map<*, *>
        assertEquals(false, counter["hit"])
        assertEquals(emptyList<Any>(), counter["effects"])
        val finished = npc("TRUCE")
        val stowed = gear("STOW", instance)
        assertEquals(finished["battle"], stowed["battle"])
        assertEquals(stowed, run())
        assertTrue(saved().equipped.isEmpty())
        assertEquals(instance, saved().replayGear?.get("p1")?.instanceId)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun aTransferredSwordKeepsItsOriginButDoesNotTeachTheRecipientSap() {
        open()
        send(CampaignVerb.SHEET, training(blade))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        val sword = saved().equipped.getValue("p1").instanceId
        gear("OFFER", sword, "to" to "p2")
        reveal("p2")
        gear("ACCEPT", sword)
        reveal("p1")
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        gear("EQUIP", sword, "ability" to "STR")
        val state = saved()
        assertEquals(mapOf("p1" to listOf(blade)), state.training)
        assertEquals("p1", state.pack?.origins?.get(sword))
        assertEquals(sword, state.equipped.getValue("p2").instanceId)
        invite()
        reveal("p1")
        faces.addAll(listOf(18, 1))
        send(CampaignVerb.CONFIRM, mapOf("join" to false))
        val legal = (reveal("p2")["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("WEAPON:resident:opening" in legal)
        assertFalse("SAP:resident:opening" in legal)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "SAP:resident:opening")) }
        assertTrue(faces.isEmpty())
        assertEquals(state.training, saved().training)
    }

    @Test
    fun chosenReactionSpendsOnceAndACrossWeaponClaimCannotRoll() {
        open()
        send(CampaignVerb.SHEET, training(blade))
        duel(false)
        val paused = npc("RETREAT:p1")
        val legal = (paused["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("ACCEPT_SAP" in legal)
        val payload = mapOf("accept" to true, "weapon" to true, "mastery" to "SAP")
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REACT, payload + ("mastery" to "VEX")) }
        assertEquals(paused, run())
        faces.addAll(listOf(18, 2))
        val command = cmd(CampaignVerb.REACT, payload)
        val result = send(CampaignVerb.REACT, payload)
        assertEquals(result, run(command))
        val effect = ((result["battle"] as Map<*, *>)["effects"] as List<*>).single() as Map<*, *>
        assertEquals("SAP", effect["mastery"])
        assertEquals("p1", effect["source"])
        assertEquals("resident:opening", effect["target"])
        assertTrue(faces.isEmpty())
    }
}
