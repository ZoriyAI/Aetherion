package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Reopening and logical event replay must preserve fractional time without charging any leg twice. */
internal class LocalTravelCarryTest : LocalRoadFixture() {
    @Test
    fun successiveFastLegsCarrySecondsAcrossReversePathsRestartsAndDuplicateFinalVotes() {
        fundedSolo()
        feet = "300"
        intent = "WALK_FAST"
        depart()
        val proposal = saved()
        assertEquals(45, proposal.walkView()["seconds"])
        val route = requireNotNull(proposal.journey?.walk).destination
        val minutes = listOf(0L, 1L, 2L, 3L)
        val carries = listOf(45, 30, 15, 0)
        for (index in 0..3) {
            val command = cmd(CampaignVerb.CONFIRM)
            val view = vote()
            assertEquals(minutes[index], saved().minute)
            assertEquals(carries[index], saved().journey?.secondsCarry)
            val count = events().size
            assertEquals(view, run(command))
            assertEquals(count, events().size)
            assertEquals(saved(), CampaignChronicle.restore(events()))
            if (index < 3) {
                returnOnExistingRoad(index, route)
            }
        }
        assertEquals(3L, saved().minute)
        assertEquals(1, generations)
        assertEquals(FIRST_PLACE, saved().here())
        assertEquals(4, saved().base.story.history.size)
    }

    @Test
    fun refusingAfterTheFirstVotePreservesPreviouslyCarriedSecondsAndTheEntireScene() {
        assemble()
        feet = "300"
        intent = "WALK_FAST"
        depart()
        vote()
        reveal("p2")
        vote()
        reveal("p1")
        val before = saved()
        intent = "RETURN_SLOW"
        destination = FIRST_PLACE
        say("Возвращаемся медленно")
        vote()
        reveal("p2")
        val cancelled = cmd(CampaignVerb.CANCEL)
        val view = send(CampaignVerb.CANCEL)
        assertEquals(view, run(cancelled))
        reveal("p1")
        val after = saved()
        assertEquals(before.minute, after.minute)
        assertEquals(45, after.journey?.secondsCarry)
        assertEquals(before.base.story, after.base.story)
        assertEquals(before.actors, after.actors)
        assertEquals(before.journey?.paths, after.journey?.paths)
        assertEquals(before.here(), after.here())
        assertNull(after.journey?.walk)
    }

    @ParameterizedTest
    @ValueSource(strings = ["WALK", "WALK_FAST"])
    fun clockObjectAlwaysIncludesCarryAndReplayCannotReplaceItByAMinuteOnlyImage(kind: String) {
        fundedSolo()
        feet = "300"
        intent = kind
        depart()
        vote()
        val events = events()
        val event = events.last()
        val clock = event.objects.single { it.key == "clock:world" }
        val after = saved()
        val image = trialJson.readTree(requireNotNull(clock.state))
        assertEquals(after.journey?.secondsCarry, image.required("secondsCarry").intValue())
        val incomplete = clock.copy(state = "{\"minute\":${after.minute}}")
        val tampered = event.copy(objects = event.objects.map { if (it == clock) incomplete else it })
        assertThrows(IllegalArgumentException::class.java) { CampaignChronicle.restore(events.dropLast(1) + tampered) }
        val scalar = clock.copy(state = after.minute.toString())
        val scalarEvent = event.copy(objects = event.objects.map { if (it == clock) scalar else it })
        assertThrows(IllegalArgumentException::class.java) { CampaignChronicle.restore(events.dropLast(1) + scalarEvent) }
    }

    private fun returnOnExistingRoad(index: Int, route: String) {
        intent = "RETURN_FAST"
        destination = if (index % 2 == 0) FIRST_PLACE else route
        proposeReturnWithoutCharge()
    }

    /** Projection is the duration of this return, independent of previously carried seconds. */
    private fun proposeReturnWithoutCharge() {
        val before = saved()
        val offered = say("Возвращаемся по той же дороге")
        val activity = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(offered).required("activity")
        assertEquals(0, activity.path("minutes").intValue())
        assertEquals(45, activity.path("seconds").intValue())
        assertEquals(before.minute, saved().minute)
        assertEquals(before.journey?.secondsCarry, saved().journey?.secondsCarry)
    }

    private fun events(): List<CampaignEvent> {
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        return events
    }
}
