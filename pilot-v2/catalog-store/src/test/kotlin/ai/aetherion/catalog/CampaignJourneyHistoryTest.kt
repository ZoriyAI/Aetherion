package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignJourneyHistoryTest {
    @Test
    fun `confirmed aid route and hero location survive reload with historical places`() = withJourneyCampaign { path, storage ->
        appendJourney(storage, 2, listOf(journeyRoute(), journeyAid()))
        appendJourney(storage, 3, listOf(journeyHero("place:next")))
        assertEquals(
            "place:origin:place:next:600:2",
            queryTestText(
                path,
                "SELECT from_key || ':' || to_key || ':' || feet || ':' || revision FROM campaign_route_trail",
            ),
        )
        assertEquals(
            "hero:p1:resident:opening:place:origin:2",
            queryTestText(
                path,
                "SELECT helper_key || ':' || recipient_key || ':' || place_key || ':' || revision FROM campaign_aid_trail",
            ),
        )
        assertEquals(
            "place:origin:3",
            queryTestText(
                path,
                "SELECT place_key || ':' || until_revision FROM campaign_hero_place_trail WHERE revision=1",
            ),
        )
        assertEquals("place:next", queryTestText(path, "SELECT place_key FROM campaign_hero_place_trail WHERE revision=3"))
        SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use {
            assertEquals(storage.history(sampleSave().campaignId, -1, 3), it.history(sampleSave().campaignId, -1, 3))
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `aid requires confirmation and earlier live co-location`() = withJourneyCampaign { path, storage ->
        assertThrows(StorageFailure.Unavailable::class.java) { appendJourney(storage, 2, listOf(journeyAid()), "SPEAK") }
        appendJourney(storage, 2, listOf(journeyHero("place:next")))
        assertThrows(StorageFailure.Unavailable::class.java) { appendJourney(storage, 3, listOf(journeyAid())) }
        // A same-event location change cannot invent pre-event co-location.
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendJourney(storage, 3, listOf(journeyHero(), journeyAid()))
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_aids"))
        assertEquals("2", queryTestText(path, "SELECT state_version FROM campaign_saves"))
    }

    @Test
    fun `aid rejects removed helper recipient and place`() {
        listOf(journeyHero(), journeyResident(), journeyPlace()).forEach { removed ->
            withJourneyCampaign { _, storage ->
                appendJourney(storage, 2, listOf(removed.copy(state = null)))
                assertThrows(StorageFailure.Unavailable::class.java) { appendJourney(storage, 3, listOf(journeyAid())) }
            }
        }
    }

    @Test
    fun `route and aid evidence cannot change or multiply on later images`() = withJourneyCampaign { path, storage ->
        appendJourney(storage, 2, listOf(journeyRoute(), journeyAid()))
        appendJourney(storage, 3, listOf(journeyRoute(), journeyAid()))
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendJourney(storage, 4, listOf(journeyRoute("""{"to":"place:next","feet":900}""")))
        }
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendJourney(storage, 4, listOf(journeyAid("""{"helper":"hero:p1","place":"place:origin","words":"changed"}""")))
        }
        appendJourney(storage, 4, listOf(journeyRoute().copy(state = null), journeyAid().copy(state = null)))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_aid_trail"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_route_trail"))
    }

    @Test
    fun `hero place rejects null wrong type duplicate unknown and non-place identities`() = withJourneyCampaign { path, storage ->
        listOf(
            """{"place":null}""",
            """{"place":4}""",
            """{"place":"missing"}""",
            """{"place":"resident:opening"}""",
            """{"place":"place:origin","place":"place:next"}""",
        ).forEach { state ->
            assertThrows(StorageFailure.Unavailable::class.java) {
                appendJourney(storage, 2, listOf(journeyHero().copy(state = state)))
            }
        }
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_hero_places"))
    }

    @Test
    fun `new resident at confirmation is not evidence of prior presence`() = withJourneyCampaign { _, storage ->
        val resident = journeyResident().copy(key = "resident:new")
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendJourney(storage, 2, listOf(resident, journeyAid().copy(parent = resident.key)))
        }
    }

    @Test
    fun `route distance boundaries are accepted`() = withJourneyCampaign { path, storage ->
        appendJourney(
            storage,
            2,
            listOf(
                journeyRoute("""{"to":"place:next","feet":300}"""),
                journeyRoute("""{"to":"place:next","feet":3000}""").copy(key = "route:two"),
            ),
        )
        assertEquals("300:3000", queryTestText(path, "SELECT min(feet) || ':' || max(feet) FROM campaign_route_trail"))
    }
}
