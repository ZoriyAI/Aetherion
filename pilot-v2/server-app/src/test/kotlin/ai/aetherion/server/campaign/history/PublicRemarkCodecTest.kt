package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class PublicRemarkCodecTest : PublicRemarkFixture() {
    @Test
    fun missingAndNullSectionsRetainLegacyHistoryHashes() {
        val game = remarkGame()
        val absent = trialJson.valueToTree<ObjectNode>(game).also { it.remove("remarks") }
        val original = absent.toString()
        val decoded = CampaignDelta.decodeCurrent(original)
        assertEquals(game, decoded)
        assertEquals(original, absent.toString())
        assertEquals(game, CampaignDelta.decodeHistory(absent))
        assertNull(decoded.remarks)
        val delta = CampaignDelta.encode(null, decoded)
        assertFalse(delta.contains("\"remarks\""))
        assertFalse(delta.contains("\"actionTerm\""))
        assertFalse(delta.contains("\"pendingAddress\""))
        assertFalse(CampaignDelta.encodeCurrent(decoded).contains("\"pendingAddress\""))
        assertFalse(delta.contains("\"recovery\""))
        assertFalse(CampaignDelta.encodeCurrent(decoded).contains("\"recovery\""))
        assertFalse(delta.contains("\"sessionContext\""))
        assertFalse(CampaignDelta.encodeCurrent(decoded).contains("\"sessionContext\""))
        val older = absent.deepCopy().also {
            it.remove(listOf("actionTerm", "pendingAddress", "recovery", "sessionContext", "seatReplies"))
        }
        assertEquals(game, CampaignDelta.decodeCurrent(older.toString()))
        assertEquals(delta, CampaignDelta.encode(null, CampaignDelta.decodeHistory(older)))
        CampaignDelta.verifyHead(delta, CampaignDelta.decodeCurrent(trialJson.writeValueAsString(game)))
        assertEquals(delta, CampaignDelta.encode(null, CampaignDelta.decodeHistory(absent)))
        assertEquals(original, absent.toString())
    }

    @Test
    fun optionalRemarksSurviveFirstWriteFurtherAppendAndReplay() {
        val before = remarkGame()
        val first = before.copy(remarks = listOf(PublicRemark(1, 0)))
        val next = first.copy(remarks = first.remarks.orEmpty() + PublicRemark(3, 2))
        val root = trialJson.createObjectNode()
        for ((old, current) in listOf(null to before, before to first, first to next)) {
            val delta = CampaignDelta.encode(old, current)
            CampaignDelta.apply(root, delta)
            assertEquals(current, CampaignDelta.decodeHistory(root))
            val snapshot = CampaignDelta.decodeCurrent(trialJson.writeValueAsString(current))
            CampaignDelta.verifyHead(delta, snapshot)
            validate(snapshot)
        }
        val tree = trialJson.valueToTree<ObjectNode>(next)
        assertEquals(listOf("position", "source"), tree.path("remarks").first().fieldNames().asSequence().toList())
        assertEquals(
            listOf(
                "remarks", "tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare",
                "bardicDice", "bardicOffer", "bardicResult", "bardicGrant", "actionTerm", "rageReceipt",
                "pendingAddress", "recovery", "sessionContext", "seatReplies",
            ),
            tree.fieldNames().asSequence().toList().takeLast(18),
        )
    }

    @Test
    fun prePartySnapshotsRejectNonNullRemarksAndKeepMissingSectionsReadable() {
        val game = remarkGame()
        val legacy = trialJson.valueToTree<ObjectNode>(game).also { it.remove("remarks") }
        assertEquals(game, readPreParty(legacy))
        legacy.putNull("remarks")
        assertEquals(game, readPreParty(legacy))
        legacy.putArray("remarks").addObject().put("position", 1).put("source", 0)
        assertThrows(IllegalArgumentException::class.java) { readPreParty(legacy) }
    }

    @Test
    fun aPrePackCurrentSnapshotStillReceivesOnlyNullRemarks() {
        val game = remarkGame()
        val legacy = trialJson.valueToTree<ObjectNode>(game)
        legacy.remove(
            listOf(
                "pack", "replayGear", "training", "spells", "market", "journey", "parleys", "placeHistory",
                "services", "commissions", "finale", "growth", "remarks", "tacticalPlan",
                "tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare",
                "bardicDice", "bardicOffer", "bardicResult", "bardicGrant", "actionTerm", "rageReceipt",
                "pendingAddress", "recovery", "sessionContext", "seatReplies",
            ),
        )
        assertEquals(game, CampaignDelta.decodeCurrent(legacy.toString()))
        val newer = listOf(
            "tacticalMind", "windResult", "mindResult", "parleyMind", "parleyMindRevision", "handsResult", "aftercare",
            "bardicDice", "bardicOffer", "bardicResult", "bardicGrant", "actionTerm", "rageReceipt",
            "pendingAddress", "recovery", "sessionContext", "seatReplies",
        )
        for (key in newer) {
            val explicitNull = legacy.deepCopy().apply { putNull(key) }
            assertThrows(IllegalArgumentException::class.java) { CampaignDelta.decodeCurrent(explicitNull.toString()) }
            val injected = legacy.deepCopy().apply { putObject(key) }
            assertThrows(IllegalArgumentException::class.java) { CampaignDelta.decodeCurrent(injected.toString()) }
        }
    }

    @Test
    fun malformedReferencesCannotBeCoercedOrSilentlyExtended() {
        val game = remarkGame().copy(remarks = listOf(PublicRemark(1, 0)))
        val malformed = listOf(
            "[]",
            "{}",
            "[{\"position\":1}]",
            "[{\"position\":1.5,\"source\":0}]",
            "[{\"position\":1,\"source\":0,\"seat\":\"p2\"}]",
            "[{\"position\":true,\"source\":0}]",
            "[{\"position\":1,\"source\":null}]",
            "[{\"position\":1,\"source\":\"0\"}]",
        )
        for (invalid in malformed) {
            val tree = trialJson.valueToTree<ObjectNode>(game)
            tree.set<com.fasterxml.jackson.databind.JsonNode>("remarks", trialJson.readTree(invalid))
            assertThrows(Exception::class.java) {
                val decoded = CampaignDelta.decodeCurrent(tree.toString())
                validate(decoded)
            }
        }
    }
}
