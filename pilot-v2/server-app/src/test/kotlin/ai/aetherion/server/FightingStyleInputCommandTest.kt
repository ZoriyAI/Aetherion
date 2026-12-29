package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class FightingStyleInputCommandTest : CampaignPartyFixture() {
    @Test
    fun invalidSheetChoicesRemainAtomicAndAnOldSheetStillWorks() {
        send(CampaignVerb.CREATE, group.copy(heroes = listOf(group.heroes.first())))
        send(CampaignVerb.ACCEPT)
        val old = run()
        for (bad in listOf("null", "\"\"", "1", "\"ARCHERY\"")) {
            val input = trialJson.valueToTree<ObjectNode>(sheet)
            input.set<JsonNode>("fightingStyle", trialJson.readTree(bad))
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, input) }
            assertEquals(old, run())
        }
        val wrongScore = trialJson.valueToTree<ObjectNode>(sheet).put("strength", "sixteen")
        val wrongSkill = trialJson.valueToTree<ObjectNode>(sheet).also { it.putArray("classSkills").add("NOT_A_SKILL") }
        val missingArmor = trialJson.valueToTree<ObjectNode>(sheet).also { it.remove("armor") }
        for (input in listOf(wrongScore, wrongSkill, missingArmor)) {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.SHEET, input) }
            assertEquals(old, run())
        }
        val result = send(CampaignVerb.SHEET, sheet.copy(armor = null))
        assertEquals(12, (result["stats"] as Map<*, *>)["ac"])
        assertEquals(result, run())
    }
}
