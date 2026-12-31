package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Adapter/schema evidence only: an actual model must still distinguish pure speech from mixed actions. */
internal class LocalResidentSpeechScopeTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun residentScopeIsClosedToWordsAndPlayAndPreservesBothPartsOfRuAndEnMoves() {
        for (words in listOf(
            "Борис, я проверяю твой пульс и перевязываю рану",
            "Boris, I check your pulse and bandage your wound.",
            "Борис, расскажи, что произошло.",
            "Boris, can you hear me?",
        )) {
            val data = json.createObjectNode().put("current", words).put("resident", "Boris").put("scopeOnly", true)
            val request = capture(StoryRole.ACCOUNT_REVIEW, data.toString())
            val schema = schema(request)
            assertEquals(listOf("scope"), schema.required("required").map { it.asText() })
            assertEquals(listOf("PLAY", "WORDS"), schema.at("/properties/scope/enum").map { it.asText() })
            assertFalse(schema.required("additionalProperties").booleanValue())
            assertEquals(data, json.readTree(request.at("/messages/1/content").textValue()))
            val task = instruction(request)
            assertTrue("resident — уже установленный" in task)
            assertTrue("всех частей current" in task)
            assertTrue("хотя бы одно самостоятельное действие" in task)
            assertTrue("При сомнении выбери PLAY" in task)
            assertTrue("Не отвечай за resident" in task)
            assertTrue("Не считай действие исполненным" in task)
        }
    }

    @Test
    fun residentSchemaMatchesCompanionWhileGeneralArrangementScopeStillAllowsOffer() {
        fun values(key: String?): List<String> {
            val data = json.createObjectNode().put("current", "Could you help?").put("scopeOnly", true)
            if (key != null) data.put(key, "Listener")
            val request = capture(StoryRole.ACCOUNT_REVIEW, data.toString())
            return schema(request).at("/properties/scope/enum").map { it.asText() }
        }
        assertEquals(listOf("PLAY", "WORDS"), values("resident"))
        assertEquals(values("companion"), values("resident"))
        assertEquals(listOf("PLAY", "WORDS", "OFFER"), values(null))
    }

    @Test
    fun generalScopeKeepsAnIndependentActionBesideAgreementOnThePlayRoute() {
        val words = "Я отвечаю спутнице вслух: давай. Перекладываю предмет у двери."
        val data = json.createObjectNode().put("current", words).put("scopeOnly", true)
        val request = capture(StoryRole.ACCOUNT_REVIEW, data.toString())
        assertEquals(data, json.readTree(request.at("/messages/1/content").textValue()))
        assertEquals(listOf("PLAY", "WORDS", "OFFER"), schema(request).at("/properties/scope/enum").map { it.asText() })
        val task = instruction(request)
        assertTrue("touching or moving an object" in task)
        assertTrue("An independent action remains PLAY even beside agreement, refusal" in task)
        assertTrue("If an independent action is uncertain choose PLAY" in task)
        assertTrue("No statement can decide for another player" in task)
        assertTrue("Leaving that only expresses withdrawal remains WORDS" in task)
        assertFalse("even if combined with leaving or another action" in task)
    }

}
