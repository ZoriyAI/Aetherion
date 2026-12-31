package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class PublicChronicleLogTest : FinaleFixture() {
    private fun request(page: Int, seat: String = who, expected: Long = revision): PersonalPageRequest {
        val body = trialJson.createObjectNode().put("seat", seat).put("expected", expected).put("chroniclePage", page)
        return requireNotNull(PersonalPageRequest.parse(body, "a".repeat(32)))
    }

    /** Reopen the persisted store and dispatcher with both model and dice explicitly unavailable. */
    private fun read(page: PersonalPageRequest): Map<String, Any?> {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            var view: Map<String, Any?>? = null
            useStore { store ->
                val director = StoryPort { _, _ -> error("History reads cannot call the GM") }
                val turn = TurnDispatcher(store, pin, director, catalog, DicePort { error("History reads cannot roll") })
                view = turn.read(base, page)
            }
            requireNotNull(view)
        }
    }

    private fun log(view: Map<String, Any?>): JsonNode = trialJson.valueToTree(view["chronicleLog"])

    @Test
    fun pagesRestoreAcrossDispatcherAndStoreRestartWithoutWritingOrAdvancingTime() {
        begin()
        assertFalse("chronicleLog" in run())
        repeat(9) { say("Открытое действие ${it + 1}.") }
        val before = saved()
        val callsBefore = modelCalls
        val first = log(read(request(1)))
        val second = log(read(request(2)))
        assertEquals(first, log(run()))
        assertEquals(1, first["page"].intValue())
        assertEquals(2, second["page"].intValue())
        assertEquals(2, first["pages"].intValue())
        assertEquals(9, first["total"].intValue())
        val entries = first["entries"].toList() + second["entries"].toList()
        assertEquals((9 downTo 1).toList(), entries.map { it["number"].intValue() })
        entries.zip(before.base.story.history.asReversed()).forEach { (entry, source) ->
            assertEquals(setOf("number", "seat", "words", "reply", "development"), entry.fieldNames().asSequence().toSet())
            assertEquals(source.hero.seat, entry["seat"].textValue())
            assertEquals(source.hero.words, entry["words"].textValue())
            assertEquals(source.gm.reply, entry["reply"].textValue())
            assertEquals(source.gm.development, entry["development"].textValue())
        }
        assertThrows(IllegalArgumentException::class.java) { read(request(3)) }
        assertEquals(before, saved())
        assertEquals(callsBefore, modelCalls)
        assertEquals(first, log(read(request(1))))
    }

    @Test
    fun privatePurchaseDoesNotChangePublicTotalsOrOrdinalsForEitherSeat() {
        begin()
        send(CampaignVerb.SHEET, cash())
        say("Публичный первый шаг.")
        publicAction = false
        say("Куплю кинжал. PRIVATE_CHRONICLE")
        send(CampaignVerb.CONFIRM, confirmation())
        publicAction = true
        say("Публичный второй шаг.")
        val own = log(read(request(1)))
        assertEquals(2, own["total"].intValue())
        assertEquals(listOf(2, 1), own["entries"].map { it["number"].intValue() })
        assertFalse("PRIVATE_CHRONICLE" in own.toString())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertFalse("chronicleLog" in run())
        reveal("p2")
        assertEquals(own, log(read(request(1))))
    }

    @Test
    fun projectionExcludesPrivateAidStatementsAndNonFreeThreadDecisionsBeforeNumbering() {
        begin()
        repeat(5) { say("Действие ${it + 1}.") }
        val source = saved()
        val history = source.base.story.history.toMutableList()
        history[0] = history[0].copy(hero = HeroLine("p1", MoveKind.FOLLOW, ThreadName.SIDE, "Принимаю предложение."))
        val game = source.copy(
            base = source.base.copy(story = source.base.story.copy(history = history)),
            journey = CampaignJourney(deeds = listOf(DirectAid(source.base.receipts.first(), 1L, 1, FIRST_PLACE, ResidentKey.OPENING))),
            remarks = listOf(PublicRemark(3, source = null, addressedTo = "p2")),
        )
        val result = log(PublicChronicleLog(game).view(null))
        assertEquals(2, result["total"].intValue())
        assertEquals(listOf(2, 1), result["entries"].map { it["number"].intValue() })
        assertEquals(listOf(history[4].hero.words, history[2].hero.words), result["entries"].map { it["words"].textValue() })
    }

    @Test
    fun questionAnswerDoesNotBecomeAChronicleEntry() {
        begin()
        say("Открываю окно.")
        publicAction = false
        val before = log(run())
        ask("Как выглядит кинжал?")
        assertEquals(before, log(read(request(1))))
    }

    @Test
    fun readsRejectStaleRevisionWrongSeatHandoffDraftAndFinale() {
        send(CampaignVerb.CREATE, group)
        assertThrows(StorageFailure.Conflict::class.java) { read(request(1)) }
        send(CampaignVerb.ACCEPT)
        assertThrows(IllegalArgumentException::class.java) { read(request(1)) }
        say("Открываю пристань.")
        val stale = request(1)
        say("Зажигаю фонарь.")
        assertThrows(StorageFailure.Conflict::class.java) { read(stale) }
        assertThrows(StorageFailure.Conflict::class.java) { read(request(1, seat = "p2")) }
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertThrows(StorageFailure.Conflict::class.java) { read(request(1, seat = "p2")) }
        reveal("p2")
        vote("PROPOSE")
        val before = saved()
        assertThrows(StorageFailure.Conflict::class.java) { read(request(1)) }
        assertEquals(before, saved())
        assertFalse("chronicleLog" in run())
    }
}

internal class PublicChronicleRequestTest {
    @Test
    fun pageParserRejectsMalformedOrAmbiguousRequests() {
        val valid = trialJson.createObjectNode().put("seat", "p1").put("expected", 2).put("chroniclePage", 1)
        assertEquals(PersonalLog.CHRONICLE, PersonalPageRequest.parse(valid, "a".repeat(32))?.log)
        val invalid = listOf(
            valid.deepCopy().put("chroniclePage", 0), valid.deepCopy().put("chroniclePage", -1),
            valid.deepCopy().put("chroniclePage", 1.0), valid.deepCopy().put("chroniclePage", "1"),
            valid.deepCopy().putNull("chroniclePage"), valid.deepCopy().put("chroniclePage", Long.MAX_VALUE),
            valid.deepCopy().put("expected", -1), valid.deepCopy().put("expected", "2"),
            valid.deepCopy().put("seat", "p5"), valid.deepCopy().put("factPage", 1),
        )
        invalid.forEach { body ->
            assertThrows(IllegalArgumentException::class.java) { PersonalPageRequest.parse(body, "a".repeat(32)) }
        }
        assertThrows(IllegalArgumentException::class.java) { PersonalPageRequest.parse(valid, null) }
    }
}
