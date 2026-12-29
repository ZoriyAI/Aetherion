package ai.aetherion.server

import ai.aetherion.domain.CampaignEvent
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignHeroClockHistoryTest : CampaignPartyFixture() {
    @Test
    fun inactiveHeroClockReplaysWithEitherKnownEncodingButCannotMaskAChangedActor() {
        launch()
        var events = emptyList<CampaignEvent>()
        useStore { events = it.history(base, 0L, revision) }
        val sheetEvent = events.last()
        val hero = sheetEvent.objects.single { it.kind == "HERO" }
        val image = trialJson.readTree(requireNotNull(hero.state))
        val actor = image.required("actor") as ObjectNode
        assertTrue(!actor.has("rageClock"))
        fun replay(): CampaignSessionV2 {
            val copy = hero.copy(state = CampaignCanonicalJson.canonicalPayload(image.toString()))
            val modified = sheetEvent.copy(objects = sheetEvent.objects.map { if (it == hero) copy else it })
            return CampaignChronicle.restore(events.dropLast(1) + modified)
        }
        assertEquals(saved(), CampaignChronicle.restore(events))
        actor.putNull("rageClock")
        assertEquals(saved(), replay())
        actor.put("currentHp", 0)
        assertThrows(IllegalArgumentException::class.java) { replay() }
    }
}
