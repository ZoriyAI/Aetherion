package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RuleMcpTest {
    @Test
    fun rejectFreeTextUnknownIdsExtraFieldsAndCostlyBatches() {
        for (args in listOf(
            """{"topics":[]}""",
            """{"topics":["SEE_ALL"]}""",
            """{"topics":["D20","D20"]}""",
            """{"topics":["D20"],"seat":"p1"}""",
            """{"topics":["D20","DEATH","SAVE","DC","TURN","DAMAGE"]}""",
        )) {
            assertThrows(IllegalArgumentException::class.java) { CatalogMcpTools.ruleCards(trialJson.readTree(args)) }
        }
    }

    @Test
    fun allConditionsAndAllMasterySummariesHaveEvidence() {
        val required = listOf(
            "BLINDED", "CHARMED", "DEAFENED", "EXHAUSTION", "FRIGHTENED", "GRAPPLED", "INCAPACITATED", "INVISIBLE",
            "PARALYZED", "PETRIFIED", "POISONED", "PRONE", "RESTRAINED", "STUNNED", "UNCONSCIOUS",
            "CLEAVE", "GRAZE", "NICK", "PUSH", "SAP", "SLOW", "TOPPLE", "VEX",
        )
        assertTrue(DirectorRules.index().containsAll(required))
        for (topic in required) {
            val card = DirectorRules.article(topic)
            assertTrue(requireNotNull(card["section"]).first().isDigit())
            assertEquals(topic, card["id"])
        }
    }
}
