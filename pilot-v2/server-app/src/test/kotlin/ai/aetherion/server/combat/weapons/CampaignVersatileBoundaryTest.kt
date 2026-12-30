package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignVersatileBoundaryTest : CampaignVersatileFixture() {
    @Test
    fun shieldKeepsTwoHandedAttackOutOfLegalAndRejectsForgedChoiceWithoutMutation() {
        equip(shield = true)
        rejectUnavailableAttack()
    }

    @Test
    fun nonVersatileWeaponRejectsTwoHandedChoiceWithoutMutation() {
        equip(id = "weapon:dagger")
        rejectUnavailableAttack()
    }

    @Test
    fun shieldKeepsTwoHandedOpportunityAttackOutOfTheOfferedWindow() {
        equip(shield = true)
        rejectUnavailableReaction()
    }

    @Test
    fun nonVersatileWeaponCannotBeUpgradedDuringAnOpportunityAttack() {
        equip(id = "weapon:dagger")
        rejectUnavailableReaction()
    }

    @Test
    fun battleRequiresExactOrderAndNeverAcceptsClientDiceDamageOrGripFields() {
        equip()
        begin()
        faces.addAll(listOf(12, 10))
        val valid = mapOf("order" to "WEAPON_2H")
        val forged = listOf(
            mapOf("order" to "weapon_2h"),
            mapOf("order" to "WEAPON_2H:npc"),
            mapOf("order" to "WEAPON_2H "),
            mapOf("order" to "ACCEPT_WEAPON_2H"),
            mapOf("order" to "WEAPON", "twoHands" to true),
            valid + ("twoHands" to true),
            valid + ("damage" to 99),
            valid + ("dice" to "99d20"),
            valid + ("weapon" to "weapon:greatsword"),
        )
        forged.forEach { reject(CampaignVerb.BATTLE, it) }
        reject(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true, "twoHands" to true))
        val result = send(CampaignVerb.BATTLE, valid)
        assertEquals(13, battle(result)["damage"])
        assertEquals(listOf(20, 10), rollSides("WEAPON_2H"))
        assertTrue(faces.isEmpty())
    }

    private fun rejectUnavailableAttack() {
        val ready = begin()
        assertTrue("WEAPON" in legal(ready))
        assertFalse("WEAPON_2H" in legal(ready))
        faces.addAll(listOf(12, 1))
        reject(CampaignVerb.BATTLE, mapOf("order" to "WEAPON_2H"))
        reject(CampaignVerb.BATTLE, mapOf("order" to "WEAPON", "twoHands" to true))
        val result = send(CampaignVerb.BATTLE, mapOf("order" to "WEAPON"))
        assertEquals(4, battle(result)["damage"])
        assertTrue(faces.isEmpty())
    }

    private fun rejectUnavailableReaction() {
        begin(1, 20)
        val pause = send(CampaignVerb.NPC_STEP)
        assertTrue("ACCEPT_WEAPON" in legal(pause))
        assertFalse("ACCEPT_WEAPON_2H" in legal(pause))
        faces.addAll(listOf(12, 1))
        reject(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true, "twoHands" to true))
        val result = send(CampaignVerb.REACT, mapOf("accept" to true, "weapon" to true))
        assertEquals(4, battle(result)["damage"])
        assertTrue(faces.isEmpty())
    }
}
