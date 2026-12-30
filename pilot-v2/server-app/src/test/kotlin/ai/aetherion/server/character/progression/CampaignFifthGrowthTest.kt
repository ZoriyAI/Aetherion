package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercise private growth through actual campaign operations, without inserting milestone positions into the save. */
internal class CampaignFifthGrowthTest : CampaignFourthGrowthFixture() {
    @Test
    fun anotherOutcomeIsRequiredAndTheFourthLevelConstitutionFeedsOnlyTheNewGain() {
        thirdLevelParty(1)
        thirdMilestone()
        grow("REVIEW")
        val pair = listOf("CON", "CON")
        val previous = option(pair)
        grow("FIXED", pair)
        val before = receipt()
        assertEquals("WAIT", fifth().path("mode").asText())
        reject(mapOf("decision" to "ROLL"))
        consequence = "Горный перевал снова проходим для караванов."
        assertEquals("REVIEW", fifth(say("Снимаю завал на перевале.")).path("mode").asText())
        val choice = fifth(grow("REVIEW"))
        assertEquals("CHOOSE", choice.path("mode").asText())
        assertEquals(3, choice.path("proficiency").intValue())
        assertEquals(consequence, choice.path("evidence").asText())
        assertFalse(reviews.last().contains("мастерская"))
        faces.add(7)
        reject(mapOf("decision" to "ROLL", "abilities" to pair))
        reject(mapOf("decision" to "ROLL", "level" to 5))
        val result = fifth(grow("ROLL"))
        assertEquals("EARNED", result.path("mode").asText())
        assertEquals(7, result.path("face").intValue())
        assertEquals(previous.path("rollGains")[6].intValue() - 3, result.path("gain").intValue())
        assertEquals(choice.path("rollGains")[6], result.path("gain"))
        assertEquals(before.path("fourth"), receipt().path("fourth"))
        assertEquals(5, saved().actor().availableHitDice.size)
        assertTrue(faces.isEmpty())
        assertEquals(result, fifth())
        reject(mapOf("decision" to "FIXED"))
    }

    @Test
    fun aDelayedHeroCanClaimBothEarnedLevelsPrivatelyWithoutASecondReview() {
        thirdLevelParty()
        thirdMilestone()
        grow("REVIEW")
        grow("FIXED", listOf("CON", "CON"))
        consequence = "Стороны освободили заложников и подписали мир."
        say("Заключаю мир на старой заставе.")
        grow("REVIEW")
        grow("FIXED")
        val first = receipt()
        val reviewCount = reviews.size
        val curtain = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), curtain.keys)
        assertTrue(fifth(reveal("p2")).isMissingNode)
        reject(mapOf("decision" to "FIXED"))
        val offer = fifth(grow("FIXED", listOf("STR", "STR")))
        assertEquals("CHOOSE", offer.required("mode").textValue())
        assertEquals(consequence, offer.required("evidence").textValue())
        val second = fifth(grow("FIXED"))
        assertEquals(offer.required("fixedGain"), second.required("gain"))
        assertEquals(first, receipt(seat = "p1"))
        assertEquals(reviewCount, reviews.size)
    }

    private fun fifth(view: Map<String, Any?> = run()): JsonNode = trialJson.valueToTree<JsonNode>(view).path("growth").path("fifth")
}
