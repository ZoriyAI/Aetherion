package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.security.MessageDigest
import java.util.HexFormat

internal class CampaignDeltaCanonicalTest {
    @Test
    fun nestedSpellAndTrainingListsAreCanonicalizedAsSets() {
        val first = """{"spells":{"p1":["spell:z","spell:a"]},"training":{"p1":["mastery:z","mastery:a"]}}"""
        val second = """{"training":{"p1":["mastery:a","mastery:z"]},"spells":{"p1":["spell:a","spell:z"]}}"""

        assertEquals(CampaignCanonicalJson.canonicalPayload(first), CampaignCanonicalJson.canonicalPayload(second))
        assertEquals(CampaignCanonicalJson.canonicalHash(first), CampaignCanonicalJson.canonicalHash(second))
    }

    @Test
    fun canonicalDeltaReplaysOnAStateWithDifferentSetOrdering() {
        val stored = trialJson.readTree(
            """{"minute":1,"conditions":["UNCONSCIOUS","PRONE"],"spells":{"p1":["spell:z","spell:a"]}}""",
        ) as ObjectNode
        val target = trialJson.readTree(
            """{"spells":{"p1":["spell:a","spell:z"]},"conditions":["PRONE","UNCONSCIOUS"],"minute":2}""",
        ) as ObjectNode
        val delta = delta(
            from = CampaignCanonicalJson.canonicalHash(stored.toString()),
            to = CampaignCanonicalJson.canonicalHash(target.toString()),
            worldMinute = 2,
        )

        CampaignDelta.apply(stored, delta)

        assertEquals(CampaignCanonicalJson.canonicalPayload(target.toString()), CampaignCanonicalJson.canonicalPayload(stored.toString()))
    }

    @Test
    fun rawFormatOneDeltaStillReplaysItsLegacyInputAndHash() {
        val stored = trialJson.readTree("""{"minute":1,"actions":["MOVE","ATTACK"]}""") as ObjectNode
        val target = stored.deepCopy().apply { put("minute", 2) }
        val delta = delta(rawHash(stored), rawHash(target), worldMinute = 2)

        CampaignDelta.apply(stored, delta)

        assertEquals(target, stored)
        assertEquals("MOVE", stored.path("actions").path(0).textValue())
        assertEquals("ATTACK", stored.path("actions").path(1).textValue())
    }

    @Test
    fun canonicalHashKeepsOrderedArraysOrderSensitive() {
        val expected = """{"minute":1,"turns":["MOVE","ATTACK"]}"""
        val changed = """{"turns":["ATTACK","MOVE"],"minute":1}"""
        val stored = trialJson.readTree(changed) as ObjectNode
        val delta = delta(
            from = CampaignCanonicalJson.canonicalHash(expected),
            to = CampaignCanonicalJson.canonicalHash(expected),
            worldMinute = 1,
        )

        assertNotEquals(CampaignCanonicalJson.canonicalHash(expected), CampaignCanonicalJson.canonicalHash(changed))
        assertThrows(IllegalArgumentException::class.java) { CampaignDelta.apply(stored, delta) }
    }

    private fun delta(from: String, to: String, worldMinute: Long): String {
        val edits = trialJson.createArrayNode()
        edits.addObject().apply {
            set<com.fasterxml.jackson.databind.JsonNode>("path", trialJson.valueToTree(listOf("minute")))
            put("value", worldMinute)
        }
        return trialJson.createObjectNode().put("format", 1).put("from", from).put("to", to)
            .put("worldMinute", worldMinute).set<com.fasterxml.jackson.databind.JsonNode>("edits", edits).toString()
    }

    private fun rawHash(root: ObjectNode): String = HexFormat.of().formatHex(
        MessageDigest.getInstance("SHA-256").digest(trialJson.writeValueAsBytes(root)),
    )
}
