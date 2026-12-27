package ai.aetherion.server

import ai.aetherion.rules.Pool
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyOpportunityToppleReplayTest : CampaignPartyFixture() {
    private fun waiting(trained: Boolean = true): Map<String, Any?> {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val input = trialJson.valueToTree<ObjectNode>(sheet.copy(strength = 10, dexterity = 10))
            .put("weapon", "weapon:quarterstaff").put("weaponAbility", "STR")
        if (trained) input.putArray("masteries").add("weapon:quarterstaff")
        send(CampaignVerb.SHEET, input)
        faces.addAll(listOf(1, 18))
        invite("resident:second")
        val result = npc("RETREAT:p1")
        assertEquals(result, run())
        return result
    }

    @Test
    fun selectedTopplePersistsExactSaveDamageAndProneAcrossRetryAndFreshStoreRead() {
        val paused = waiting()
        val legal = (paused["battle"] as Map<*, *>)["legal"] as List<*>
        assertTrue("ACCEPT_TOPPLE" in legal)
        val payload = mapOf("accept" to true, "weapon" to true, "mastery" to "TOPPLE")
        val command = cmd(CampaignVerb.REACT, payload)
        faces.addAll(listOf(18, 1, 9))
        val result = send(CampaignVerb.REACT, payload)
        val battle = result["battle"] as Map<*, *>
        assertEquals(true, battle["hit"])
        assertEquals(1, battle["damage"])
        assertEquals(listOf(18, 1, 9), battle["dice"])
        val member = (battle["members"] as List<*>).map { it as Map<*, *> }.single { it["id"] == "resident:opening" }
        assertEquals(true, member["prone"])
        assertEquals(10, member["x"])
        assertEquals(result, run(command))
        assertEquals(result, run())
        val state = saved()
        assertEquals(3, state.residents.memories.getValue(ResidentKey.OPENING).health.hp)
        assertEquals(0, state.actors.getValue("p1").resources.single { it.pool == Pool.REACTION }.left)
        assertEquals("ACCEPT_TOPPLE", requireNotNull(state.party).decisions.last().key)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun oldWeaponOnlyReactionRetainsTwoDiceAndNeverAddsAnUnchosenSave() {
        waiting()
        faces.addAll(listOf(18, 1))
        val result = send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true))
        assertEquals(result, run())
        val battle = result["battle"] as Map<*, *>
        assertEquals(listOf(18, 1), battle["dice"])
        assertTrue((battle["members"] as List<*>).all { !(it as Map<*, *>)["prone"].let { prone -> prone == true } })
        assertEquals("ACCEPT_WEAPON", requireNotNull(saved().party).decisions.last().key)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun forgedMasteryFlagsOrWeaponClaimsDoNotChangeThePendingReaction() {
        val paused = waiting(false)
        assertFalse("ACCEPT_TOPPLE" in ((paused["battle"] as Map<*, *>)["legal"] as List<*>))
        val before = saved()
        for (input in listOf(
            mapOf("accept" to true, "weapon" to true, "mastery" to "TOPPLE"),
            mapOf("accept" to false, "weapon" to true, "mastery" to "TOPPLE"),
            mapOf("accept" to true, "weapon" to false, "mastery" to "TOPPLE"),
            mapOf("accept" to true, "weapon" to true, "mastery" to "PUSH"),
        )) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REACT, input) }
            assertEquals(paused, run())
            assertEquals(before, saved())
        }
        assertTrue(faces.isEmpty())
    }
}
