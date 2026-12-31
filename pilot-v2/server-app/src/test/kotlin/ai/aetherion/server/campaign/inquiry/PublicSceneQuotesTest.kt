package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class PublicSceneQuotesTest {
    private val text = "Рыбачка ответила: «Приду, если к рассвету уляжется ветер»."
    private val words = "Дам 5 зм, если вы найдете северные ворота."
    private val line = HeroLine("p2", MoveKind.FREE, null, words)
    private val outcome = Narration(NarrationKind.SCENE, text, "Ветер пока не стих.")

    private fun context(): ObjectNode {
        val data = trialJson.createObjectNode()
        data.putObject("group").putArray("heroes").addObject().put("seat", "p2").put("character", "Рита")
        data.putObject("current").put("kind", "QUESTION").put("words", "Что она ответила?")
        data.putObject("continuity").putArray("evidence").addPOJO(PublicStoryEvidence(17, line, outcome))
        return trialJson.readTree(data.toString()) as ObjectNode
    }

    @Test
    fun anUnknownPlaceDetailMayAlreadyBeInThePlayersOwnPublicHistory() {
        val data = context()
        data.putObject("newsTopics").put("NEWS_OPENING", "Рыбачка")
        data.putObject("world").put("opening", "Над рекой ветер.")
        val roles = mutableListOf<StoryRole>()
        val director = StoryPort { role, request ->
            roles += role
            val prompt = trialJson.readTree(request)
            when (prompt.path("witnessInquiry").asText()) {
                "SOURCE" -> """{"source":"PRESENT"}"""
                "DETAIL" -> """{"source":"UNKNOWN"}"""
                else -> {
                    assertFalse(prompt.has("newsTopics"))
                    val key = prompt.at("/continuity/evidence/0/replyKey").textValue()
                    trialJson.writeValueAsString(SceneOffer(key, "", ""))
                }
            }
        }
        val result = WitnessInquiry(director, "Что она ответила и что видно сейчас?").question(data.toString())
        assertEquals(PublicQuote(text), result)
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACCOUNT_REVIEW, StoryRole.GM), roles)
    }

    @Test
    fun anOldPublicSourcePreservesConditionalSpeechEvenWhenTheModelAddsAFalseRefusal() {
        var calls = 0
        val director = StoryPort { role, data ->
            calls++
            assertEquals(StoryRole.GM, role)
            val key = trialJson.readTree(data).at("/continuity/evidence/0/replyKey").textValue()
            trialJson.writeValueAsString(SceneOffer(key, "Она отказалась.", ""))
        }
        val result = WitnessInquiry(director, "Что она ответила?").question(context().toString())
        assertEquals(PublicQuote(text), result)
        assertEquals(1, calls)
    }

    @Test
    fun exactWordsBelongToTheVisibleSpeakerAndCannotBecomeANewCommand() {
        val data = context()
        val quotes = PublicSceneQuotes.offer(data)
        val key = data.at("/continuity/evidence/0/wordsKey").textValue()
        val result = quotes.resolve(SceneOffer(key, "", ""))
        assertEquals(PublicQuote("Рита — «$words»"), result)
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("REPLY_999", "", "")) }
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer(key, "", "Другой результат")) }
    }

    @Test
    fun aWholeExchangePreservesTheSpatialRelationEvenWhenTheModelParaphrasesIt() {
        val data = context()
        val row = data.at("/continuity/evidence/0") as ObjectNode
        (row.path("intention") as ObjectNode).put("words", "Рисую второй круг рядом с первым.")
        (row.path("outcome") as ObjectNode).put("reply", "Два круга лежат рядом. Камень остаётся в первом.")
        val director = StoryPort { _, request ->
            val key = trialJson.readTree(request).at("/continuity/evidence/0/recapKey").textValue()
            trialJson.writeValueAsString(SceneOffer(key, "Круги концентрические.", ""))
        }
        val result = WitnessInquiry(director, "Что я сделал и где теперь камень?").question(data.toString())
        assertEquals(PublicQuote("Рита — «Рисую второй круг рядом с первым.» Два круга лежат рядом. Камень остаётся в первом."), result)
    }

    @Test
    fun chronologyOffersOnlyItsOwnConfirmedPublicExchange() {
        val data = context()
        data.remove("continuity")
        val chronology = data.putArray("publicChronology")
        chronology.addObject().putPOJO("hero", line).putNull("gm")
        chronology.addObject().putPOJO("hero", line.copy(kind = MoveKind.QUESTION)).putPOJO("gm", outcome)
        chronology.addObject().putPOJO("hero", line).putPOJO("gm", outcome)
        val materialized = trialJson.readTree(data.toString()) as ObjectNode
        val quotes = PublicSceneQuotes.offer(materialized)
        assertFalse(materialized.at("/publicChronology/0").has("recapKey"))
        assertFalse(materialized.at("/publicChronology/1").has("recapKey"))
        val key = materialized.at("/publicChronology/2/recapKey").textValue()
        assertEquals(PublicQuote("Рита — «$words» $text"), quotes.resolve(SceneOffer(key, "", "")))
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("RECAP_999", "", "")) }
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer(key, "", "Новый результат")) }
    }

    @Test
    fun oversizedRecapsKeepIndividualSourcesAndDoNotRenumberLaterKeys() {
        val data = context()
        val first = data.at("/continuity/evidence/0") as ObjectNode
        (first.path("outcome") as ObjectNode).put("reply", "а".repeat(PUBLIC_LINE_LIMIT))
        val second = data.putArray("publicChronology").addObject()
        second.putObject("hero").put("seat", "p2").put("kind", "FREE").put("words", words)
        second.putObject("gm").put("kind", "SCENE").put("reply", text)
        val quotes = PublicSceneQuotes.offer(data)
        assertFalse(first.has("recapKey"))
        assertEquals("WORDS_1", first.path("wordsKey").asText())
        assertEquals("REPLY_1", first.path("replyKey").asText())
        assertEquals("RECAP_2", second.path("recapKey").asText())
        assertEquals(PublicQuote("а".repeat(PUBLIC_LINE_LIMIT)), quotes.resolve(SceneOffer("REPLY_1", "", "")))
        assertEquals(PublicQuote("Рита — «$words» $text"), quotes.resolve(SceneOffer("RECAP_2", "", "")))
    }

    @Test
    fun privateQuestionsUnconfirmedStatementsAndUnrelatedTextAreNotQuoteSources() {
        val data = context()
        data.remove("continuity")
        data.putArray("recent").addObject().putObject("hero").put("kind", "QUESTION").put("words", "Секрет")
        data.putArray("statementsOnly").addPOJO(line)
        data.putObject("world").put("replyKey", "REPLY_1")
        val quotes = PublicSceneQuotes.offer(data)
        assertFalse(data.has("quoteKeys"))
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("REPLY_1", "", "")) }
        val normal = SceneOffer("ANSWER", "На воде рябь.", "")
        assertEquals(normal, quotes.resolve(normal))
    }
}
