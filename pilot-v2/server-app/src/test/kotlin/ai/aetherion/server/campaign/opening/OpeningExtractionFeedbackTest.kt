package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Files

/** Extraction failures use the existing CREATE retry and never become invented opening facts. */
internal class OpeningExtractionFeedbackTest : OpeningRosterFixture() {
    private var persistentFailure = false
    private val longQuote = "На мысу живут ровно два мастера. Герой 1 и"
    override val extractor = StoryPort { role, raw ->
        assertEquals(StoryRole.ARCHITECT, role)
        val query = trialJson.readTree(raw)
        queries.add(query)
        val quote = if (persistentFailure || queries.size == 1) longQuote else "мысу"
        val resident = """{"name":null,"role":"Мастер"}"""
        """{"explicitCount":2,"countText":"ровно два мастера","residents":[$resident,$resident],"openingAnchors":["$quote"]}"""
    }

    @Test
    fun invalidEightWordAnchorSendsOnlyItsSafeCodeToSecondExtractionBeforeCreatingWorld() {
        assertEquals(8, Regex("[\\p{L}]+").findAll(longQuote).count())
        val generator = StoryPort { role, raw ->
            checkDraftContext(role, raw)
            assertEquals(listOf("мысу"), drafts.single().path("openingAnchors").map { it.asText() })
            draft()
        }
        val created = dispatch(cmd(CampaignVerb.CREATE, company), generator)
        assertEquals(2, queries.size)
        assertFalse(queries.first().has("validationError"))
        assertEquals(
            queries.first().deepCopy<ObjectNode>().put("validationError", "INVALID_OPENING_ANCHORS"),
            queries.last(),
        )
        assertFalse(queries.last().has("openingAnchorRepair"))
        assertFalse(queries.last().has("openingAnchors"))
        assertEquals(1, drafts.size)
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "VALIDATED"), statuses())
        assertEquals(listOf("Сава", "Лина"), people(created).map { it.path("person").asText() })
        useStore {
            val saved = requireNotNull(it.load(base))
            val world = CampaignDelta.decodeCurrent(saved.payload).base.story.world
            assertEquals("Мыс", world.place)
            assertEquals("Ветер стих", world.opening)
            assertEquals(1L, saved.stateVersion)
            assertEquals(1, it.history(base, 0L, Long.MAX_VALUE).size)
            assertFalse(saved.payload.contains("INVALID_OPENING_ANCHORS"))
            assertFalse(saved.payload.contains("openingAnchorRepair"))
            assertFalse(saved.payload.contains("openingAnchors"))
        }
    }

    @Test
    fun persistentInvalidAnchorExhaustsTwoExtractionsWithoutGeneratingOrSavingAWorld() {
        persistentFailure = true
        val failure = assertThrows(StorageFailure.Unavailable::class.java) {
            val unexpected = StoryPort { _, _ -> error("Invalid extraction reached downstream generation") }
            dispatch(cmd(CampaignVerb.CREATE, company), unexpected)
        }
        assertEquals("INVALID_OPENING_ANCHORS", (failure.cause as InvalidCampaignDraft).reason)
        assertEquals(2, queries.size)
        assertFalse(queries.first().has("validationError"))
        assertEquals("INVALID_OPENING_ANCHORS", queries.last().path("validationError").asText())
        assertTrue(drafts.isEmpty())
        assertEquals(listOf("REQUESTED", "REGENERATE", "REQUESTED", "EXHAUSTED"), statuses())
        val reasons = Files.readAllLines(log).map(trialJson::readTree)
            .filter { it.hasNonNull("reason") }.map { it.path("reason").asText() }
        assertEquals(listOf("INVALID_OPENING_ANCHORS", "INVALID_OPENING_ANCHORS"), reasons)
        useStore {
            assertNull(it.load(base))
            assertTrue(it.history(base, 0L, Long.MAX_VALUE).isEmpty())
        }
    }

    @Test
    fun freshValidExtractionDoesNotForwardForgedRepairOrUnrelatedValidationErrors() {
        for (reason in listOf(null, "OPENING_ANCHOR_MISSING", "INVALID_OPENING_ROSTER", "FORGED_REASON")) {
            val scene = trialJson.createObjectNode().put("premise", premise)
            scene.putArray("heroes")
            if (reason != null) scene.put("validationError", reason)
            scene.putObject("openingAnchorRepair").put("validationError", "INVALID_OPENING_ANCHORS")
            scene.putArray("openingAnchors").add("invented anchor")
            val plan = OpeningRoster.extract(scene, inspectQuery)
            plan.verify("""{"place":"Мыс","opening":"Тихое утро"}""")
        }
    }

    private val inspectQuery = StoryPort { _, raw ->
        val query = trialJson.readTree(raw)
        assertFalse(query.has("validationError"))
        assertFalse(query.has("openingAnchorRepair"))
        assertFalse(query.has("openingAnchors"))
        assertEquals(
            setOf("openingRosterQuery", "openingAnchorsQuery", "premise", "heroNames"),
            query.fieldNames().asSequence().toSet(),
        )
        """{"explicitCount":null,"countText":null,"residents":[],"openingAnchors":["мысу"]}"""
    }
}
