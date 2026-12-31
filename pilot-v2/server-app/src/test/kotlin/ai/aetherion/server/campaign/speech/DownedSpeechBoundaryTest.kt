package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Only present testimony about an unavailable speaker may block the current turn. */
internal class DownedSpeechBoundaryTest {
    private val down = DownedNarration(
        trialJson.readTree(
            """{"people":[{"person":"Драгомил","down":true},{"person":"Tom","down":true}]}""",
        ),
    )

    @Test
    fun freshPastSpeechAndModifiedActionsAreRejectedInBothLanguages() {
        for (text in listOf(
            "Драгомил ответил: «Можно».",
            "Драгомил медленно уходит.",
            "Поверженный Драгомил отвечает.",
            "Tom quietly walked away.",
            "Fallen Tom replied: “Yes.”",
            "Велимир молчит. Драгомил ответил: «Можно».",
            "“Tom walked away.” Tom says: “I am here.”",
        )) {
            assertTrue(down.contradicts(text), text)
        }
    }

    @Test
    fun quotationsMemoriesAndNegatedActionsDoNotInventFreshActions() {
        for (text in listOf(
            "Велимир вспоминает: «Драгомил ответил: да. Драгомил уходит».",
            "«Драгомил ответил: да» — вспоминает Велимир.",
            "Раньше Драгомил ответил: «Можно».",
            "Велимир помнит, как Драгомил медленно уходит.",
            "Драгомил медленно не уходит.",
            "Поверженный Драгомил не отвечает.",
            "Tom quietly did not walk away.",
            "Earlier Tom quietly walked away.",
            "She remembers: “Tom replied: yes. Tom walked away.”",
            "\"Tom walked away.\" is an old quotation.",
            "If Tom walks away, we will notice.",
        )) {
            assertFalse(down.contradicts(text), text)
        }
    }
}
