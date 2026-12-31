package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class PublicQuoteIdentityTest {
    private val words = "Рисую второй круг рядом с первым."
    private val reply = "Два круга лежат рядом."
    private val line = HeroLine("p2", MoveKind.FREE, null, words)
    private val outcome = Narration(NarrationKind.SCENE, reply, "Камень остаётся в первом.")

    private fun context(): ObjectNode {
        val data = trialJson.createObjectNode()
        val heroes = data.putObject("group").putArray("heroes")
        heroes.addObject().put("seat", "p2").put("character", "Рита")
        heroes.addObject().put("seat", "p3").put("character", "Иван")
        val recent = data.putArray("recent")
        val chronology = data.putArray("publicChronology")
        for (position in listOf(11, 14)) {
            recent.addObject().put("position", position).putPOJO("hero", line).putPOJO("gm", outcome)
        }
        chronology.addObject().put("position", 11).putPOJO("hero", line).putPOJO("gm", outcome)
        chronology.addObject().put("position", 12).putPOJO("hero", line).putNull("gm")
        chronology.addObject().put("position", 14).putPOJO("hero", line).putPOJO("gm", outcome)
        return trialJson.readTree(data.toString()) as ObjectNode
    }

    private fun assertRowsPreserved(original: JsonNode, actual: JsonNode) {
        assertEquals(original.size(), actual.size())
        actual.forEachIndexed { index, row ->
            for (field in listOf("position", "hero", "gm")) {
                assertEquals(original[index].path(field), row.path(field))
            }
        }
    }

    @Test
    fun identicalExchangesAlignByPositionAcrossSpeechOnlyGaps() {
        val scene = context()
        val original = scene.deepCopy()
        val quotes = PublicSceneQuotes.offer(scene)
        assertEquals(
            listOf("WORDS_1", "REPLY_1", "RECAP_1", "WORDS_2", "REPLY_2", "RECAP_2"),
            scene.path("quoteKeys").map { it.asText() },
        )
        assertEquals(listOf("RECAP_1", "RECAP_2"), scene.path("recent").map { it.path("recapKey").asText() })
        assertEquals("RECAP_1", scene.at("/publicChronology/0/recapKey").asText())
        assertEquals("RECAP_2", scene.at("/publicChronology/2/recapKey").asText())
        assertFalse(scene.at("/publicChronology/1").has("recapKey"))
        for (field in listOf("recent", "publicChronology")) {
            assertRowsPreserved(original.path(field), scene.path(field))
        }
        for (key in listOf("RECAP_1", "RECAP_2")) {
            assertEquals(PublicQuote("Рита — «$words» $reply"), quotes.resolve(SceneOffer(key, "", "")))
        }
        for (key in listOf("RECAP_0", "RECAP_100")) {
            assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer(key, "", "")) }
        }
    }

    @Test
    fun offeringAgainWithoutSourcesClearsKeysAndCannotResolveAnEarlierQuote() {
        val data = context()
        PublicSceneQuotes.offer(data)
        val staleKey = data.at("/recent/0/recapKey").textValue()
        data.remove(listOf("recent", "recalled", "continuity", "publicChronology"))
        val quotes = PublicSceneQuotes.offer(data)
        assertFalse(data.has("quoteKeys"))
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer(staleKey, "", "")) }
    }

    @Test
    fun onePositionCannotJoinDifferentAuthorsOrDifferentContent() {
        for ((field, value) in listOf("seat" to "p3", "words" to "Рисую один круг.")) {
            val data = context()
            (data.at("/publicChronology/0/hero") as ObjectNode).put(field, value)
            assertThrows(IllegalArgumentException::class.java) { PublicSceneQuotes.offer(data) }
        }
        val data = context()
        (data.at("/publicChronology/0/gm") as ObjectNode).put("reply", "Круги концентрические.")
        assertThrows(IllegalArgumentException::class.java) { PublicSceneQuotes.offer(data) }
    }
}
