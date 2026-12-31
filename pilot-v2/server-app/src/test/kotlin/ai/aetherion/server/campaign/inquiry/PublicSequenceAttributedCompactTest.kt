package ai.aetherion.server

import ai.aetherion.server.PublicOutcomeEvidence.Scope
import ai.aetherion.server.PublicOutcomeEvidence.Selection
import ai.aetherion.server.PublicQuoteSpanFixture.move
import ai.aetherion.server.PublicQuoteSpanFixture.scene
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Compact BOTH keeps complete ordered records and frozen validated authors, without long declarations. */
internal class PublicSequenceAttributedCompactTest {
    private val span = SceneOffer("SPAN_1_2", "Invented source.", "")
    private val declaration = "I explain my intended action carefully: " + "x".repeat(170)
    private val first = "The gate stays shut despite the attempt, and the guard does not accept the request."
    private val correction = "Correction: the bell did not ring."
    private val second = "Nobody agrees to the offer; the papers remain unsigned and the messenger leaves."
    private val other = "Иван — «Другой»"

    private fun context(locale: String): ObjectNode = scene(locale).apply {
        withArray("/group/heroes").addObject().put("seat", "p3").put("character", other)
        move(this, 1, declaration, "$first $correction")
        move(this, 2, declaration, second).withObject("/hero").put("seat", "p3").put("character", "Forged author")
    }

    private fun expected(english: Boolean, one: String = "$first $correction", two: String = second): PublicQuote {
        val label = if (english) "After the heroes' declarations, the GM recorded: " else "После заявок героев ведущий записал: "
        fun quoted(text: String) = if (english) "“$text”" else "«$text»"
        val initial = if (one == "$first $correction") "${quoted(first)} ${quoted(correction)}" else quoted(one)
        return PublicQuote("${label}Рита → $initial $other → ${quoted(two)}")
    }

    @Test
    fun completeOriginalRecordsFitBeforeRetryInBothLanguages() {
        for (locale in listOf("RU", "EN")) {
            val data = context(locale)
            val quotes = PublicSceneQuotes.offer(data)
            data.withArray("/group/heroes").forEach { (it as ObjectNode).put("character", "Changed name") }
            data.withArray("publicChronology").forEach { (it as ObjectNode).withObject("/hero").put("seat", "unknown") }
            val actual = quotes.reviewSequence(span, { error("Complete original records already fit") }) {
                Selection(Scope.BOTH, listOf("E3", "E2", "E1"))
            }
            assertEquals(expected(locale == "EN"), actual)
        }
    }

    @Test
    fun oneRetryCanUseTheSameCompactFormatterForCompleteShorterRecords() {
        val data = context("EN")
        (data.at("/publicChronology/0/gm") as ObjectNode).put("reply", "A".repeat(290) + ". $first")
        (data.at("/publicChronology/1/gm") as ObjectNode).put("reply", "B".repeat(290) + ". $second")
        var retries = 0
        val result = PublicSceneQuotes.offer(data).reviewSequence(span, {
            retries++
            listOf("E4", "E2")
        }) { Selection(Scope.BOTH, listOf("E1", "E2", "E3", "E4")) }
        assertEquals(1, retries)
        assertEquals(expected(true, first), result)
    }

    @Test
    fun missingTurnAndActuallyOversizedCompleteRecordsStillNarrowOnce() {
        for (missing in listOf(true, false)) {
            val data = context("RU")
            if (!missing) {
                (data.at("/publicChronology/0/gm") as ObjectNode).put("reply", "А".repeat(300))
                (data.at("/publicChronology/1/gm") as ObjectNode).put("reply", "Б".repeat(300))
            }
            val selected = listOf("E1", "E2")
            var retries = 0
            val result = PublicSceneQuotes.offer(data).reviewSequence(span, {
                retries++
                selected
            }) { Selection(Scope.BOTH, selected) }
            assertEquals(1, retries)
            assertEquals(PublicQuote("Вся запись не помещается. Какой момент проверить?"), result)
        }
    }
}
