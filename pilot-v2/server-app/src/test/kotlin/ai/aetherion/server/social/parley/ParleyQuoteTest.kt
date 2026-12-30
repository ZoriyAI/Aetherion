package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ParleyQuoteTest {
    private val request = "Остановись! Я починю передатчик, если дашь мне убежище."

    @Test
    fun speakerCannotAppropriateTheQuotedWorkInEitherBranch() {
        for (reply in listOf("Даю убежище — починю передатчик.", "Убежище не дам — не починю передатчик.")) {
            assertFalse(ParleyQuote.attributable(request, reply))
        }
        assertFalse(ParleyQuote.attributable("Мы сами отведём волков", "Сами отведем волков."))
        assertFalse(ParleyQuote.attributable("I'll repair the roof", "I will repair it."))
    }

    @Test
    fun topicAndDifferentPersonCanBeShared() {
        val reply = "Даю убежище — почини передатчик."
        assertTrue(ParleyQuote.attributable(request, reply))
        assertTrue(ParleyQuote.attributable("Согласен ли ты?", "Я согласен."))
    }
}
