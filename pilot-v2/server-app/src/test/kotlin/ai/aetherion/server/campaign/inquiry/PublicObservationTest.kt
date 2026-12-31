package ai.aetherion.server

import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** A past intention and a later observation are distinct, even when the model sends invented prose. */
internal class PublicObservationTest {
    @Test
    fun quotedObservationIsAttributedAndCannotAssertANewCurrentFact() {
        val data = scene()
        move(data, 7, "Несу чашу.", "Чаша пуста.")
        move(data, 9, "Заглядываю.", "На дне вода.")
        val quotes = PublicSceneQuotes.offer(data)
        assertEquals("На дне вода.", data.at("/reports/REPLY_2").asText())
        assertEquals(listOf("OBS_1_2"), data.path("observations").map { it.asText() })
        assertEquals(
            PublicQuote(
                "Заявка: Рита — «Несу чашу.» Позже ведущий описал сцену так: «На дне вода.» " +
                    "По этой записи нельзя подтвердить, что сейчас всё так же.",
            ),
            quotes.resolve(SceneOffer("OBS_1_2", "Вода замёрзла.", "")),
        )
        for (bad in listOf("OBS_2_1", "OBS_01_2", "OBS_1_1", "OBS_1_3")) {
            assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer(bad, "", "")) }
        }
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("OBS_1_2", "", "change")) }
    }

    @Test
    fun compactEnglishPairSurvivesFourLongInterveningMovesButNotABrokenWindow() {
        val data = scene("EN")
        move(data, 1, "I leave a mark.")
        repeat(4) { move(data, it + 2, "x".repeat(500)) }
        move(data, 6, "I look.", "The mark has faded.")
        val quotes = PublicSceneQuotes.offer(data)
        val observation = SceneOffer("OBS_1_6", "", "")
        val answer = quotes.resolve(observation) as PublicQuote
        assertEquals(
            "Declaration: Рита — «I leave a mark.» The GM later described the scene: “The mark has faded.” " +
                "This record alone cannot confirm the current state.",
            answer.text,
        )
        (data.at("/publicChronology/3") as com.fasterxml.jackson.databind.node.ObjectNode).putNull("gm")
        val revised = PublicSceneQuotes.offer(data)
        assertThrows(IllegalArgumentException::class.java) { revised.resolve(observation) }
    }

    @Test
    fun reviewCannotSwitchTheFirstDeclarationOrAcceptAnUnknownOutcome() {
        val data = scene()
        repeat(3) { move(data, it + 1, "Шаг $it.", "Ответ $it.") }
        val quotes = PublicSceneQuotes.offer(data)
        val offer = SceneOffer("OBS_1_3", "", "")
        val reply = quotes.review(offer) {
            assertEquals(mapOf("E1" to "[1.reply] Ответ 0.", "E2" to "[2.reply] Ответ 1.", "E3" to "[3.reply] Ответ 2."), it)
            emptyList<String>()
        }
        assertEquals(PublicQuote("Рита — «Шаг 0.» Не удалось подтвердить результат по записям."), reply)
        assertThrows(IllegalArgumentException::class.java) { quotes.review(offer) { listOf("OBS_2_3") } }
        assertThrows(IllegalArgumentException::class.java) { quotes.review(offer.copy(kind = "OBS_4_3")) { error("Unreachable") } }
    }

    @Test
    fun noOversizePairAndNoStaleObservationAfterProjectionChanges() {
        val data = scene("EN")
        move(data, 1, "I look around.")
        move(data, 2, "I listen.", "x".repeat(590))
        data.putArray("observations").add("OBS_1_2")
        val quotes = PublicSceneQuotes.offer(data)
        assertFalse(data.has("observations"))
        assertFalse(data.has("reports"))
        assertThrows(IllegalArgumentException::class.java) { quotes.resolve(SceneOffer("OBS_1_2", "", "")) }
    }
}
