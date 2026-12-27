package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

internal class CampaignRelatedOutcomesTest : LocalRoadFixture() {
    private val label = "Северный циферблат"
    private val cue = "Показываю северный ЦИФЕРБЛАТ и прошу напомнить условия."
    private val nothing = exchangeRecord("Тихо.", "Смеркается.")
    private val original = exchangeRecord("$label — знак для встречи.", "Встреча у фонтана.")
    private val change = exchangeRecord("Фонтан закрыт.", "$label — встречу перенесли к кузнице.")
    private val rumour = exchangeRecord("Говорят, $label теперь у мельницы.", "Прохожий передал непроверенный слух.")

    private fun exchangeRecord(reply: String, change: String, words: String = "Слушаю.") =
        Exchange(HeroLine("p1", MoveKind.FREE, null, words), Narration(NarrationKind.SCENE, reply, change))

    private fun context(events: List<Exchange>, kind: MoveKind = MoveKind.FREE): JsonNode {
        val game = saved()
        val base = game.base.copy(story = game.base.story.copy(history = game.base.story.history + events))
        val line = HeroLine("p1", kind, null, cue)
        return trialJson.valueToTree(CampaignContinuity.context(game.copy(base = base), line))
    }

    @Test
    fun keepTheCorrectionBetweenTheOriginalAndAnUnverifiedAccountAcrossTheRecentBoundary() {
        fundedSolo()
        for (kind in listOf(MoveKind.QUESTION, MoveKind.FREE)) {
            for (later in listOf(0, 8)) {
                val records = listOf(original, change) + List(10) { nothing } + rumour + List(later) { nothing }
                val source = context(records, kind).path("relatedOutcomes")
                assertEquals(listOf(1, 2, 13), source.map { it["position"].intValue() })
                val expected = listOf(original, change, rumour)
                assertEquals(expected.map { it.gm.reply }, source.map { it["reply"].textValue() })
                assertEquals(expected.map { it.gm.development }, source.map { it["development"].textValue() })
            }
        }
    }

    @Test
    fun noPrivateAidIntentOrUnrelatedRefrainBecomesCorroboration() {
        fundedSolo()
        intent = "AID_OPENING"
        say("Дина, помогаю перенести «Северный циферблат» с секретной меткой.")
        vote()
        val claim = exchangeRecord("Сосед молчит.", "Ничего не изменилось.", "$label якобы у сада.")
        val sparse = List(12) { nothing } + claim + original
        assertFalse(context(sparse).has("relatedOutcomes"))
        assertFalse(context(List(18) { original }).has("relatedOutcomes"))
        val records = context(sparse + change)
        assertEquals(listOf(15, 16), records.path("relatedOutcomes").map { it["position"].intValue() })
        assertFalse("секретной" in records.toString())
    }

    @Test
    fun restrictTheChainToThreeLinkedOutcomesAndRetainAnActualNewerUpdate() {
        fundedSolo()
        val short = context(listOf(original, change, rumour))
        assertEquals(listOf(1, 2, 3), short.path("relatedOutcomes").map { it["position"].intValue() })
        val last = exchangeRecord("Новое решение.", "$label — соберёмся в часовне.")
        val events = listOf(original, change, rumour, last) + List(13) { nothing }
        assertEquals(listOf(2, 3, 4), context(events).path("relatedOutcomes").map { it["position"].intValue() })
    }
}
