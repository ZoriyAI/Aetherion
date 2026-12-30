package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignReplayIntegrityTest : CampaignRuntimeFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM && reply == "SCENE") {
            trialJson.writeValueAsString(SceneOffer("SCENE", "Паромщик кивнул.", "Встреча у верфи состоялась."))
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun events(): List<CampaignEvent> {
        var result = emptyList<CampaignEvent>()
        useStore { result = it.history(base, -1, revision) }
        return result
    }

    @Test
    fun aChangedOrFractionalWorldClockFailsEvenWithTheOriginalSnapshotHash() {
        launch()
        val events = events()
        val state = CampaignChronicle.restore(events)
        val delta = trialJson.readTree(events.last().delta) as ObjectNode
        val changed = delta.put("worldMinute", state.minute + 1).toString()
        val fractional = delta.put("worldMinute", state.minute + 0.5).toString()
        for (invalid in listOf(changed, fractional)) {
            assertThrows(StorageFailure.Integrity::class.java) { CampaignDelta.verifyHead(invalid, state) }
            assertThrows(IllegalArgumentException::class.java) {
                CampaignChronicle.restore(events.dropLast(1) + events.last().copy(delta = invalid))
            }
        }
    }

    @Test
    fun droppedReorderedAndMisattributedEventsCannotBecomeHistory() {
        launch()
        reply = "SCENE"
        say("Отдаю лодку паромщику.")
        val history = events()
        assertEquals(4, history.size)
        val last = history.last()
        val variants = listOf(
            history.filter { it.revision != 2L },
            history.take(2) + last + history[2],
            history.dropLast(1) + last.copy(seat = "p2"),
            history.dropLast(1) + last.copy(input = "{}"),
            history.take(1) + history[1].copy(objects = emptyList()),
        )
        variants.forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { CampaignChronicle.restore(invalid) }
        }
        assertEquals(history, events())
    }

    @Test
    fun twoRoundsOfRestKeepTheOriginalClockAndDoNotCopyOldConversations() {
        launch()
        reply = "SCENE"
        say("Первая встреча у верфи.")
        reply = "SHORT"
        say("Отдыхаю час.")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_FINISH)
        say("Ещё час отдыха.")
        send(CampaignVerb.CONFIRM)
        val history = events()
        val clock = history.flatMap { it.objects }.filter { it.key == "clock:world" }
        assertEquals(listOf(0, 60, 120).map { "{\"minute\":$it}" }, clock.map { it.state })
        val legacy = history.map { event ->
            event.copy(
                objects = event.objects.map { image ->
                    if (image.key == "clock:world") {
                        image.copy(state = trialJson.readTree(image.state).required("minute").asText())
                    } else {
                        image
                    }
                },
            )
        }
        assertEquals(120L, CampaignChronicle.restore(legacy).minute)
        val wrong = legacy.map { event ->
            event.copy(objects = event.objects.map { if (it.key == "clock:world") it.copy(state = "999") else it })
        }
        assertThrows(IllegalArgumentException::class.java) { CampaignChronicle.restore(wrong) }
        assertTrue(history.drop(4).none { "Первая встреча" in it.delta })
        assertEquals(60L, CampaignChronicle.restore(history.take(6)).minute)
        assertEquals(120L, CampaignChronicle.restore(history).minute)
    }
}
