package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Check the actual JSON decoder contract sent to a local model on the controlled repair. */
internal class OpeningQuoteChoicesTest : ResidentRolesRequestFixture() {
    private fun choices(premise: String, error: String? = "INVALID_OPENING_ANCHORS"): List<String> {
        val query = json.createObjectNode().put("openingRosterQuery", true).put("openingAnchorsQuery", true)
        query.put("premise", premise)
        if (error != null) query.put("validationError", error)
        val captured = request(StoryRole.ARCHITECT, query)
        return schema(captured).at("/properties/openingAnchors/items/enum").map { it.textValue() }
    }

    @Test
    fun retryCanQuoteSixWordsAndPreservesCaseWithoutRewritingThePlayer() {
        val long = "после заката подо льдом показались огни старого города"
        val premise = "На острове, $long. Без дороги. Опиши вид."
        val allowed = choices(premise)
        assertTrue("после заката подо льдом показались огни" in allowed)
        assertTrue("огни старого города" in allowed)
        assertFalse("старый город" in allowed)
        assertFalse("дороги" in allowed)
        assertFalse("Опиши" in allowed)
        assertFalse(long in allowed)
        assertTrue(allowed.all { it in premise && it.split(" ").size <= 6 })
        assertTrue(allowed.distinct() == allowed)
    }

    @Test
    fun aPreviousSentenceCannotNegateANewLandmarkAndRepeatsStayUnique() {
        val ru = choices("Без дороги. Маяк на скале. Маяк горит.")
        assertTrue("Маяк на скале" in ru)
        assertFalse("дороги" in ru)
        assertTrue(ru.count { it == "Маяк" } == 1)
        val en = choices("No roads. Beacon above the lake.")
        assertTrue("Beacon above the lake" in en)
        assertFalse("roads" in en)
    }

    @Test
    fun separatePremisesNeverShareAlternativesAndOrdinaryExtractionStaysOpen() {
        val premise = "Old houses sit under the cliffs."
        assertTrue(choices(premise, null).isEmpty())
        assertTrue(choices(premise, "INVALID_OPENING_ROSTER").isEmpty())
        assertTrue("Old houses" in choices(premise))
        assertFalse("Old houses" in choices("Stone stairs lead up the tower."))
        assertTrue(choices("   ").isEmpty())
    }
}
