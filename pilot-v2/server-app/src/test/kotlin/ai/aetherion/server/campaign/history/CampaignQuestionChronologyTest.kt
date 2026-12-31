package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Public words retain their order across a private gap without becoming executed world actions. */
internal class CampaignQuestionChronologyTest : CampaignRuntimeFixture() {
    private val first = exchange("p1", "Герой 2, я называю второй вариант. Твой ответ?")
    private val second = exchange("p2", "Мой ответ — второй.")
    private val third = exchange("p3", "Я наблюдаю, свой вариант не называю.")

    private fun exchange(seat: String, words: String) =
        Exchange(HeroLine(seat, MoveKind.FREE, null, words), Narration(NarrationKind.SCENE, "Ответ мира.", "Видимое следствие."))

    private fun state(records: List<Exchange>, statement: Int? = null): CampaignSessionV2 {
        val initial = campaignDraft(group.copy(heroes = draft(3).heroes), gm)
        return initial.copy(
            base = initial.base.copy(phase = CampaignPhase.PLAY, story = initial.base.story.copy(history = records)),
            remarks = statement?.let { listOf(PublicRemark(it, source = null, addressedTo = "p2")) },
        )
    }

    private fun rows(state: CampaignSessionV2): JsonNode = trialJson.valueToTree(QuestionHistory(state).chronology())

    @Test
    fun publicStatementThenReplyThenObservationRetainTheirAuthorsAndOriginalOrder() {
        val game = state(listOf(first, second, third), statement = 0)
        val records = rows(game)
        assertEquals(listOf(1, 2, 3), records.map { it.path("position").intValue() })
        assertEquals(listOf("p1", "p2", "p3"), records.map { it.at("/hero/seat").textValue() })
        assertEquals(listOf(first, second, third).map { it.hero.words }, records.map { it.at("/hero/words").textValue() })
        assertTrue(records[0].path("gm").isNull)
        assertEquals(trialJson.valueToTree<JsonNode>(second.gm), records[1].path("gm"))
        assertEquals(trialJson.valueToTree<JsonNode>(third.gm), records[2].path("gm"))
        assertEquals(setOf("position", "hero", "gm"), records[0].fieldNames().asSequence().toSet())
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Напомни порядок наших реплик.")
        assertTrue(CampaignContinuity.context(game, line).getValue("evidence").let { it as List<*> }.isEmpty())
        assertEquals(listOf(second, third), game.withPublicHistory(omitRemarks = true).base.story.history)
    }

    @Test
    fun identicalWordsAndDifferentSeatOrderUsePositionsInsteadOfMatchingText() {
        val reply = second.copy(hero = second.hero.copy(words = first.hero.words))
        val records = rows(state(listOf(reply, first, third), statement = 1))
        assertEquals(listOf("p2", "p1", "p3"), records.map { it.at("/hero/seat").textValue() })
        assertEquals(listOf(1, 2, 3), records.map { it.path("position").intValue() })
        assertFalse(records[0].path("gm").isNull)
        assertTrue(records[1].path("gm").isNull)
    }

    @Test
    fun knownPrivatePurchaseLeavesAPositionGapWithoutAnyWordsOrOutcome() {
        val hidden = exchange("p2", "PRIVATE_WORDS")
            .copy(gm = Narration(NarrationKind.SCENE, "PRIVATE_REPLY", "PRIVATE_DEVELOPMENT"))
        val game = state(listOf(first, hidden, second, third), statement = 0)
        val sale = Purchase(SaleQuote(ResidentKey.OPENING, "weapon:club", 1), "p2", "item:private", position = 1)
        val records = rows(game.copy(market = CampaignMarket(emptyMap(), listOf(sale), null)))
        assertEquals(listOf(1, 3, 4), records.map { it.path("position").intValue() })
        assertEquals(listOf("p1", "p2", "p3"), records.map { it.at("/hero/seat").textValue() })
        assertFalse("PRIVATE_" in records.toString())
        assertTrue(records[0].path("gm").isNull)
    }

    @Test
    fun publicWindowIsBoundedAfterPrivacyFilteringAndDoesNotRenumberTheHistory() {
        val records = List(40) { index -> exchange("p${index % 3 + 1}", "Запись $index") }
        val game = state(records)
        val sales = (38..39).map { index ->
            Purchase(SaleQuote(ResidentKey.OPENING, "weapon:club", 1), records[index].hero.seat, "item:$index", index)
        }
        val visible = rows(game.copy(market = CampaignMarket(emptyMap(), sales, null)))
        assertEquals(listOf(33, 34, 35, 36, 37, 38), visible.map { it.path("position").intValue() })
        assertFalse("Запись 38" in visible.toString() || "Запись 39" in visible.toString())
    }

    @Test
    fun unresolvedLegacyPurchaseStillHidesAllEarlierStatementsFromItsBuyer() {
        val game = state(listOf(first, second, third, second))
        val sale = Purchase(SaleQuote(ResidentKey.OPENING, "weapon:club", 1), "p2", "item:legacy")
        val visible = rows(game.copy(market = CampaignMarket(emptyMap(), listOf(sale), null, privateHistoryBefore = 3)))
        assertEquals(listOf(1, 3, 4), visible.map { it.path("position").intValue() })
        assertEquals(emptyList<Map<String, Any?>>(), QuestionHistory(state(emptyList())).chronology())
    }
}

/** A reopened dispatcher must deliver the projection to QUESTION without publishing its private answer. */
internal class CampaignQuestionChronologyContextTest : CompanionContextFixture() {
    override val gm = StoryPort { role, context ->
        val data = trialJson.readTree(context)
        if (role == StoryRole.GM && data.at("/current/kind").asText() == "QUESTION") {
            calls += role
            sent[role] = data
            trialJson.writeValueAsString(Narration(NarrationKind.ANSWER, "PRIVATE_ANSWER", ""))
        } else {
            super.gm.propose(role, context)
        }
    }

    private fun ask() = send(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "Напомни порядок реплик.")),
    )

    @Test
    fun questionGetsAllThreeSpeakersInOrderWhileFreeAndPublicHistoryKeepTheirExistingScope() {
        assemble(3)
        say("«Герой 2, я называю второй вариант. Твой ответ?»")
        passTo("p2")
        say("Мой ответ — второй.")
        assertFalse(sent.getValue(StoryRole.GM).has("publicChronology"))
        passTo("p3")
        say("Я наблюдаю, свой вариант не называю.")
        passTo("p1")
        val before = saved()
        ask()
        val data = sent.getValue(StoryRole.GM)
        val rows = data.path("publicChronology")
        assertEquals(listOf(1, 2, 3), rows.map { it.path("position").intValue() })
        assertEquals(listOf("p1", "p2", "p3"), rows.map { it.at("/hero/seat").textValue() })
        assertTrue(rows[0].path("gm").isNull)
        assertEquals(listOf(2, 3), data.path("recent").map { it.path("position").intValue() })
        assertEquals(rows[1].path("recapKey"), data.at("/recent/0/recapKey"))
        assertTrue(rows[1].path("recapKey").isTextual)
        assertEquals(listOf("p2", "p3"), data.path("recent").map { it.at("/hero/seat").textValue() })
        assertEquals(before.base.story.history, saved().base.story.history)
        ask()
        assertFalse("PRIVATE_ANSWER" in sent.getValue(StoryRole.GM).toString())
    }
}
