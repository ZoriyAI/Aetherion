package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.TravelPace
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** One strict journey format includes pace/carry explicitly; omissions and substitutions are rejected. */
internal class LocalTravelPersistenceTest : LocalRoadFixture() {
    @Test
    fun explicitNormalAndZeroCarryRoundTripWithoutInventingTravelStateForOtherCampaigns() {
        fundedSolo()
        val withoutJourney = saved()
        val clockBefore = CampaignObjects.changes(null, withoutJourney).single { it.key == "clock:world" }
        assertFalse(trialJson.readTree(requireNotNull(clockBefore.state)).has("secondsCarry"))
        depart()
        val state = saved()
        val payload = CampaignDelta.encodeCurrent(state)
        val raw = trialJson.readTree(payload)
        assertEquals(0, raw.required("journey").required("secondsCarry").intValue())
        assertEquals("NORMAL", raw.at("/journey/walk/pace").textValue())
        val clock = CampaignObjects.changes(null, state).single { it.key == "clock:world" }
        assertEquals(0, trialJson.readTree(requireNotNull(clock.state)).required("secondsCarry").intValue())
        val restored = CampaignDelta.decodeCurrent(payload)
        assertEquals(TravelPace.NORMAL, restored.journey?.walk?.pace)
        assertEquals(0, restored.journey?.secondsCarry)
        assertEquals(state, restored)
        val delta = CampaignDelta.encode(null, state)
        CampaignDelta.verifyHead(delta, restored)
        val root = trialJson.createObjectNode()
        CampaignDelta.apply(root, delta)
        assertEquals(state, CampaignDelta.decodeHistory(root))
        assertEquals(payload, CampaignDelta.encodeCurrent(restored))
    }

    @Test
    fun missingPaceOrCarryIsRejectedByBothSnapshotAndHistoryDecoders() {
        fundedSolo()
        depart()
        val encoded = CampaignDelta.encodeCurrent(saved())
        for (field in listOf("pace", "secondsCarry")) {
            val tree = trialJson.readTree(encoded) as ObjectNode
            val parent = if (field == "pace") tree.at("/journey/walk") else tree.path("journey")
            (parent as ObjectNode).remove(field)
            assertThrows(JsonProcessingException::class.java) { CampaignDelta.decodeCurrent(tree.toString()) }
            assertThrows(JsonProcessingException::class.java) { CampaignDelta.decodeHistory(tree) }
        }
    }

    @Test
    fun changedPaceAndCarryRoundTripThroughDeltasAndCannotMasqueradeAsTheEarlierSnapshot() {
        fundedSolo()
        depart()
        val before = saved()
        val road = requireNotNull(before.journey)
        val after = before.copy(journey = road.copy(secondsCarry = 15, walk = requireNotNull(road.walk).copy(pace = TravelPace.FAST)))
        val root = trialJson.createObjectNode()
        CampaignDelta.apply(root, CampaignDelta.encode(null, before))
        val delta = CampaignDelta.encode(before, after)
        CampaignDelta.apply(root, delta)
        assertEquals(after, CampaignDelta.decodeHistory(root))
        val encoded = CampaignDelta.encodeCurrent(after)
        assertEquals("FAST", trialJson.readTree(encoded).at("/journey/walk/pace").textValue())
        assertEquals(after, CampaignDelta.decodeCurrent(encoded))
        assertThrows(StorageFailure.Integrity::class.java) { CampaignDelta.verifyHead(delta, before) }
        assertThrows(StorageFailure.Integrity::class.java) { CampaignDelta.verifyHead(CampaignDelta.encode(null, before), after) }
    }

    @Test
    fun explicitNullUnknownEnumsAndWrongScalarTypesRemainInvalidRatherThanDefaulting() {
        fundedSolo()
        depart()
        val encoded = CampaignDelta.encodeCurrent(saved())
        for (pace in listOf("null", "0", "true", "\"QUICK\"", "\"slow\"", "\"\"")) {
            val tree = trialJson.readTree(encoded) as ObjectNode
            (tree.at("/journey/walk") as ObjectNode).set<com.fasterxml.jackson.databind.JsonNode>("pace", trialJson.readTree(pace))
            assertThrows(JsonProcessingException::class.java) { CampaignDelta.decodeCurrent(tree.toString()) }
        }
        for (carry in listOf("null", "-1", "7", "60", "2147483648", "15.0", "\"15\"", "true")) {
            val tree = trialJson.readTree(encoded) as ObjectNode
            (tree.path("journey") as ObjectNode).set<com.fasterxml.jackson.databind.JsonNode>("secondsCarry", trialJson.readTree(carry))
            assertThrows(JsonProcessingException::class.java) { CampaignDelta.decodeCurrent(tree.toString()) }
        }
        assertTrue(requireNotNull(saved().journey).secondsCarry == 0)
    }

    @Test
    fun overflowingWholeMinuteClockRejectsTheLastVoteWithAFixedPrivateDiagnostic() {
        fundedSolo()
        feet = "300"
        intent = "WALK_SLOW"
        depart()
        val before = saved().copy(minute = Long.MAX_VALUE)
        val failure = assertThrows(StorageFailure.Unavailable::class.java) { before.decideWalk(cmd(CampaignVerb.CONFIRM)) }
        val rows = mutableListOf<String>()
        CampaignDiagnostic { rows += it }.unavailable(failure)
        assertEquals(listOf("CAMPAIGN_FAILURE reason=TRAVEL_CLOCK_OVERFLOW lastRole=NONE"), rows)
        assertEquals(Long.MAX_VALUE, before.minute)
        assertEquals(0, before.journey?.secondsCarry)
        assertEquals(FIRST_PLACE, before.here())
        assertEquals(TravelPace.SLOW, before.journey?.walk?.pace)
        assertEquals(0L, saved().minute)
        assertTrue(saved().base.story.history.isEmpty())
    }
}
