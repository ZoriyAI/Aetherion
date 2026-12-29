package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A forged award must fail before a saved hero can gain HP or rewrite earlier encounters. */
internal class FifthGrowthPersistenceTest {
    private val previous = LevelGain(
        null,
        8,
        third = ThirdLevelGain(null, 8, HeroSubclass.CHAMPION),
        fourth = FourthLevelGain(null, 8, listOf(CheckAbility.STR, CheckAbility.STR)),
    )

    @Test
    fun newReceiptIsOptionalButStrictlyTypedAndAppendOnly() {
        val old = trialJson.valueToTree<ObjectNode>(previous)
        assertFalse(old.has("fifth"))
        assertEquals(previous, trialJson.treeToValue(old, LevelGain::class.java))
        val current = previous.copy(fifth = FifthLevelGain(6, 8))
        assertEquals(current, trialJson.readValue(trialJson.writeValueAsString(current), LevelGain::class.java))
        assertTrue(previous.precedes(current))
        assertFalse(current.precedes(previous))
        assertFalse(current.precedes(current.copy(fifth = FifthLevelGain(null, 8))))
        assertFalse(current.precedes(current.copy(fourth = previous.fourth?.copy(gain = 9))))
        assertThrows(IllegalArgumentException::class.java) { current.copy(fourth = null) }
    }

    @Test
    fun rejectNullMissingCoercedOrUnrecognisedFields() {
        val invalid = listOf(
            "null",
            """{"gain":8}""",
            """{"face":null,"gain":8,"level":5}""",
            """{"face":"5","gain":7}""",
            """{"face":0,"gain":1}""",
            """{"face":null,"gain":8.0}""",
            """{"face":null,"gain":0}""",
        )
        for (json in invalid) {
            val node = trialJson.valueToTree<ObjectNode>(previous)
            node.set<com.fasterxml.jackson.databind.JsonNode>("fifth", trialJson.readTree(json))
            assertThrows(JsonProcessingException::class.java) { trialJson.treeToValue(node, LevelGain::class.java) }
        }
    }
}
