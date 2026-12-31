package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SeatReplyTest : CampaignPartyFixture() {
    @Test
    fun `personal recall is server selected and cannot import a supplied reply or a different seat`() {
        assemble(2)
        val state = saved()
        val quote = SeatReply("Синий туман.", state.base.revision)
        val other = SeatReply("Другая лодка.", state.base.revision - 1)
        val saved = state.copy(seatReplies = mapOf(who to quote, "p2" to other))
        val line = HeroLine(who, MoveKind.QUESTION, null, "Напомни?")
        val selector = SceneOffer("MY_LAST_REPLY", "", "")
        val context = """{"offerPersonalRecall":true}"""
        val result = saved.personalRecall(line, selector, context)
        assertEquals("Прежний ответ вам: Синий туман.", result.base.answer?.reply)
        assertEquals(saved.seatReplies, result.seatReplies)
        assertEquals(saved.base.story, result.base.story)
        val unknown = state.personalRecall(line, selector, context)
        assertEquals("У вашего героя нет сохранённого ответа. Можно переспросить.", unknown.base.answer?.reply)
        assertThrows(IllegalArgumentException::class.java) { saved.personalRecall(line, selector, "{}") }
        assertThrows(IllegalArgumentException::class.java) { saved.personalRecall(line.copy(seat = "p2"), selector, context) }
        assertThrows(IllegalArgumentException::class.java) { saved.personalRecall(line, selector.copy(reply = "Подмена"), context) }
    }

    @Test
    fun `legacy snapshots stay sparse and wrong seats or impossible revisions fail`() {
        assemble(2)
        val state = saved()
        val old = CampaignDelta.encodeCurrent(state)
        assertFalse(trialJson.readTree(old).has("seatReplies"))
        assertEquals(old, CampaignDelta.encodeCurrent(CampaignDelta.decodeCurrent(old)))
        val quote = SeatReply("Запомни это имя.", state.base.revision)
        val invalid = listOf(
            emptyMap(),
            mapOf("p3" to quote),
            mapOf("p1" to quote.copy(atRevision = state.base.revision + 1)),
            mapOf("p1" to quote, "p2" to quote),
        )
        invalid.forEach { replies ->
            assertThrows(IllegalArgumentException::class.java) { state.copy(seatReplies = replies).validateSeatReplies() }
        }
        assertThrows(IllegalArgumentException::class.java) { quote.copy(atRevision = 0) }
        assertThrows(IllegalArgumentException::class.java) { quote.copy(reply = "а".repeat(PUBLIC_LINE_LIMIT + 1)) }
    }

    @Test
    fun `seat reply projection requires an active personal question and survives codec roundtrip`() {
        assemble(2)
        val state = saved()
        val quote = SeatReply("Синий туман.", state.base.revision)
        val saved = state.copy(seatReplies = mapOf(who to quote))
        val decoded = CampaignDelta.decodeCurrent(CampaignDelta.encodeCurrent(saved))
        val line = HeroLine(who, MoveKind.QUESTION, null, "Напомни?")
        val tree = trialJson.createObjectNode()
        decoded.includeSessionContext(tree, line)
        assertEquals(true, tree.required("offerPersonalRecall").booleanValue())
        assertFalse(tree.toString().contains(quote.reply))
        assertFalse(tree.has("sessionContext"))
        listOf(line.copy(seat = "p2"), line.copy(kind = MoveKind.FREE)).forEach {
            val restricted = trialJson.createObjectNode()
            decoded.includeSessionContext(restricted, it)
            assertFalse(restricted.has("offerPersonalRecall"))
            assertThrows(IllegalArgumentException::class.java) { decoded.rememberReply(it) }
        }
    }
}
