package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** The NEWS review is already attempt two; it must share prose validation without a third call. */
internal class TestimonyNarrationReviewTest {
    private val first = SceneOffer("NEWS_SECOND", "", "")

    @Test
    fun aSecondAnswerCannotMakeADownedResidentSpeakInEitherLocale() {
        for ((locale, prose) in listOf("RU" to "Борис отвечает: да.", "EN" to "Борис answers: yes.")) {
            assertEquals(
                SceneOffer("ANSWER", ResidentPresence.notice(locale == "EN").reply, ""),
                review(SceneOffer("ANSWER", prose, ""), locale),
            )
        }
    }

    @Test
    fun aSecondAnswerStillAllowsAnAvailableWitnessToMentionADownedResident() {
        val answer = SceneOffer("ANSWER", "Рада говорит: Борис лежит у ворот.", "")
        assertEquals(answer, review(answer))
    }

    @Test
    fun secondAnswerFormatFailuresAreRejectedWithoutAnotherModelCall() {
        for ((reply, issue) in listOf("Я".repeat(601) to NarrationIssue.REPLY_LIMIT, "Ответ\rстроки" to NarrationIssue.REPLY_FORMAT)) {
            val failure = assertThrows(RejectedNarration::class.java) { review(SceneOffer("ANSWER", reply, "")) }
            assertEquals(issue, failure.issue)
        }
    }

    @Test
    fun anUnchangedNewsSelectionRetainsItsOwnEvidenceContract() {
        assertEquals(first, review(first))
    }

    private fun review(resolved: SceneOffer, locale: String = "RU"): SceneOffer {
        val context = trialJson.writeValueAsString(
            mapOf(
                "world" to mapOf("place" to "Двор", "opening" to "У ворот тихо."),
                "group" to mapOf("worldTerms" to mapOf("locale" to locale)),
                "people" to listOf(mapOf("person" to "Борис", "down" to true), mapOf("person" to "Рада", "down" to false)),
                "newsTopics" to mapOf("NEWS_SECOND" to "Рада"),
                "recent" to emptyList<String>(),
                "current" to mapOf("words" to "Рада, что произошло?"),
            ),
        )
        var calls = 0
        val director = StoryPort { role, _ ->
            assertEquals(StoryRole.GM, role)
            calls++
            assertEquals(1, calls, "Testimony review must not request a third draft")
            trialJson.writeValueAsString(resolved)
        }
        return try {
            reviewTestimony(first, context, director)
        } finally {
            assertEquals(1, calls)
        }
    }
}
