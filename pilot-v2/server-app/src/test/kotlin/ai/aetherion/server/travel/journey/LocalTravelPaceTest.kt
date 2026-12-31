package ai.aetherion.server

import ai.aetherion.ai.LocalWalkActivity
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.TravelPace
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.EnumSource
import org.junit.jupiter.params.provider.ValueSource

/** Exercises the real dispatcher, reopened SQLite save and accepted event replay for local pace choices. */
internal class LocalTravelPaceTest : LocalRoadFixture() {
    @ParameterizedTest
    @EnumSource(LocalWalkActivity::class)
    fun allSixDirectionAndPacePairsUseTheSameMeasuredRoad(action: LocalWalkActivity) {
        fundedSolo()
        feet = "1200"
        if (action.returning) {
            depart()
            vote()
            destination = FIRST_PLACE
        }
        val before = saved()
        intent = action.name
        val activity = activity(say("Выбираю соседнее место"))
        val expectedMinutes = when (action.pace) {
            TravelPace.SLOW -> 6
            TravelPace.NORMAL -> 4
            TravelPace.FAST -> 3
        }
        assertEquals(action.pace.name, activity.path("pace").textValue())
        assertEquals(expectedMinutes, activity.path("minutes").intValue())
        assertEquals(0, activity.path("seconds").intValue())
        assertEquals(action.returning, activity.path("returning").booleanValue())
        assertEquals(before.minute, saved().minute)
        val operation = cmd(CampaignVerb.CONFIRM)
        val arrived = vote()
        val after = saved()
        assertEquals(arrived, run(operation))
        assertEquals(after, saved())
        assertEquals(before.minute + expectedMinutes, after.minute)
        assertEquals(before.actors, after.actors)
        assertEquals(before.base.plan, after.base.plan)
        assertEquals(0, after.journey?.secondsCarry)
        assertEquals(1, generations)
    }

    @Test
    fun fourSeatsSeeTheSameSlowProposalAndCannotChangeItAfterTheFirstConsent() {
        assemble(4, starter = "p3")
        feet = "300"
        intent = "WALK_SLOW"
        val proposed = activity(say("Идём быстро"))
        assertEquals("SLOW", proposed.path("pace").textValue())
        assertEquals(1, proposed.path("minutes").intValue())
        assertEquals(30, proposed.path("seconds").intValue())
        vote()
        for (seat in listOf("p1", "p2", "p4")) {
            assertEquals(proposed, activity(reveal(seat)))
            val before = saved()
            rejectPayloads(CampaignVerb.CONFIRM, before)
            rejectPayloads(CampaignVerb.CANCEL, before)
            assertEquals(0L, before.minute)
            assertEquals(0, before.journey?.secondsCarry)
            vote()
        }
        reveal("p3")
        assertEquals(1L, saved().minute)
        assertEquals(30, saved().journey?.secondsCarry)
        assertTrue(requireNotNull(saved().base.answer).reply.contains("1 мин. 30 сек."))
    }

    @ParameterizedTest
    @ValueSource(strings = ["RETURN", "RETURN_SLOW", "RETURN_FAST"])
    fun returnRequiresAKnownEdgeBeforeAnyTimeCanBeSpent(kind: String) {
        fundedSolo()
        intent = kind
        destination = FIRST_PLACE
        val before = saved()
        assertThrows(StorageFailure.Unavailable::class.java) { say("Назад") }
        assertEquals(before, saved())
        assertEquals(0, generations)
    }

    @Test
    fun allReturnPacesRejectBlankOrUnknownTargetsWithoutChangingTheSave() {
        fundedSolo()
        depart()
        vote()
        for (kind in listOf("RETURN", "RETURN_SLOW", "RETURN_FAST")) {
            intent = kind
            for (target in listOf("", "place:" + "f".repeat(32))) {
                destination = target
                val before = saved()
                assertThrows(StorageFailure.Unavailable::class.java) { say("Назад") }
                assertEquals(before, saved())
            }
        }
        assertEquals(1, generations)
        assertNull(saved().journey?.walk)
    }

    /** Neither vote permits modifying the fixed proposal or supplying the elapsed duration. */
    private fun rejectPayloads(verb: CampaignVerb, before: CampaignSessionV2) {
        for (payload in listOf(mapOf("pace" to "FAST"), mapOf("seconds" to 0), mapOf("destination" to FIRST_PLACE))) {
            assertThrows(IllegalArgumentException::class.java) { run(cmd(verb, payload)) }
            assertEquals(before, saved())
        }
    }

    private fun activity(view: Map<String, Any?>): JsonNode = trialJson.valueToTree<JsonNode>(view).required("activity")
}
