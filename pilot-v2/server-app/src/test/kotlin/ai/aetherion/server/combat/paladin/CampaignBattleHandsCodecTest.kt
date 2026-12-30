package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBattleHandsCodecTest {
    @Test
    fun historicalAbsentFieldsRoundTripWithoutChangingCanonicalBytesForDuelAndParty() {
        val legacy = """{"battle":{"decisions":[{"order":"END_TURN","rolls":[]}]},""" +
            """"party":{"decisions":[{"owner":"p1","key":"END_TURN","rolls":[]}]}}"""
        val tree = trialJson.readTree(legacy) as ObjectNode
        tree.influenceFields(encode = false)
        assertTrue(tree.path("battle").path("decisions")[0].path("hands").isNull)
        assertTrue(tree.path("party").path("decisions")[0].path("hands").isNull)
        tree.influenceFields(encode = true)
        assertFalse(tree.path("battle").path("decisions")[0].has("hands"))
        assertFalse(tree.path("party").path("decisions")[0].has("hands"))
        assertEquals(legacy, trialJson.writeValueAsString(tree))
    }

    @Test
    fun payloadRequiresExactlyTargetIntegerPointsAndBooleanCleanse() {
        val valid = """{"target":"p1","points":1,"cleanse":false}"""
        val malformed = listOf(
            "[]", "true", "{}", valid.replace("false", "null"), valid.replace("false", "0"),
            valid.replace("1,", "1.5,"), valid.replace("1,", "2147483648,"),
            valid.replace("\"p1\"", "null"), valid.replace("false}", "false,\"extra\":0}"),
        )
        malformed.forEach { payload ->
            val tree = trialJson.readTree("""{"hands":$payload}""") as ObjectNode
            assertThrows(IllegalArgumentException::class.java) { tree.handsField(encode = false) }
        }
        val tree = trialJson.readTree("""{"hands":$valid}""") as ObjectNode
        tree.handsField(encode = false)
        tree.handsField(encode = true)
        assertEquals(valid, trialJson.writeValueAsString(tree.path("hands")))
    }
}
