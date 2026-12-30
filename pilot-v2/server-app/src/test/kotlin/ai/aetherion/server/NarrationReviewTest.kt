package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class NarrationReviewTest {
    private val data = trialJson.createObjectNode()
    private val seen = mutableListOf<String>()
    private val review = NarrationReview(true) { seen += it }

    @Test
    fun bothAttemptsReportFixedReasonsWithoutPlayerOrModelContent() {
        val oversized = raw("Я".repeat(601))
        assertEquals(NarrationIssue.REPLY_LIMIT, review.inspect(oversized, data, 1) { null }.second)
        val action = raw("Непубличное имя произносит: «Согласен!»")
        assertEquals(null, review.inspect(action, data, 2) { NarrationIssue.HERO_ACTION }.first)
        assertEquals(
            listOf("NARRATION_REJECT attempt=1 reason=REPLY_LIMIT", "NARRATION_REJECT attempt=2 reason=HERO_ACTION"),
            seen,
        )
    }

    @Test
    fun aMalformedShapeRequestsRepairWithoutPassingItsContentToTheReviewer() {
        val result = review.inspect("""{"kind":5,"reply":"Приватная фраза"}""", data, 1) { error("No valid scene") }
        assertEquals(null to NarrationIssue.INVALID_PROPOSAL, result)
        assertEquals(listOf("NARRATION_REJECT attempt=1 reason=INVALID_PROPOSAL"), seen)
    }

    @Test
    fun settledTermsCannotBeReplacedByRegeneration() {
        data.put("resumeAccount", true)
        assertThrows(StorageFailure.Unavailable::class.java) {
            review.inspect(raw("Ответ", "Подмена"), data, 1) { error("No valid scene") }
        }
        assertEquals(listOf("NARRATION_REJECT attempt=1 reason=INVALID_PROPOSAL"), seen)
    }

    @Test
    fun aDisabledOrFailingSinkCannotInfluenceTheVerdict() {
        val quiet = NarrationReview(false) { seen += it }
        val broken = NarrationReview(true) { error("failed sink") }
        for (operator in listOf(quiet, broken)) {
            assertEquals(NarrationIssue.REPLY_FORMAT, operator.inspect(raw("возврат\rстроки"), data, 1) { null }.second)
            assertEquals(NarrationIssue.DEVELOPMENT_FORMAT, operator.inspect(raw("Ответ.", ""), data, 2) { null }.second)
            assertEquals(NarrationIssue.MIXED_OFFER, operator.inspect(raw("Ответ.", "Шум.", "ASK"), data, 1) { null }.second)
            assertEquals("Гул.", operator.inspect(raw("Гул."), data, 2) { null }.first?.reply)
        }
        assertTrue(seen.isEmpty())
    }

    private fun raw(reply: String, change: String = "Стемнело.", kind: String = "SCENE") =
        trialJson.writeValueAsString(SceneOffer(kind, reply, change))
}
