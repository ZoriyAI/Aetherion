package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.StorageFailure
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class PrivateContractTest : ServiceFixture() {
    @Test
    fun equalNamesAtTheSamePlaceAreIndependentReferralsAcrossSeats() {
        begin()
        send(CampaignVerb.SHEET, cash())
        val first = terms()
        send(CampaignVerb.CONFIRM, first)
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        val peer = reveal("p2")
        assertFalse(provider in peer.toString())
        assertFalse("activeLog" in peer)
        send(CampaignVerb.SHEET, cash())
        val second = terms()
        assertNotEquals(first["contact"], second["contact"])
        assertEquals(2, enquiries.size)
        assertTrue(trialJson.readTree(enquiries.last()).path("contacts").isEmpty)
        val before = saved()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, first) }
        assertEquals(before, saved())
        send(CampaignVerb.CONFIRM, second)
        assertEquals(4800L, run()["purseCp"])
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        val view = send(CampaignVerb.CONTINUE)
        assertEquals(4800L, view["purseCp"])
        assertEquals(1, (view["serviceLog"] as Map<*, *>)["total"])
        val final = saved()
        assertEquals(2, final.services?.contracts?.size)
        useStore { assertEquals(final, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }

    @Test
    fun anotherWitnessCannotIntroduceTheSameContactAgainToTheSameHero() {
        fundedSolo()
        send(CampaignVerb.CONFIRM, terms())
        intent = "HIRE_SECOND"
        val before = saved()
        repeat(2) { draftsQueue += referral + ("person" to provider.uppercase()) }
        assertThrows(StorageFailure.Unavailable::class.java) { say("Лев, хочу нанять перевозчика.") }
        assertTrue("PROVIDER_CONFLICT" in enquiries.last())
        assertEquals(before, saved())
    }

    @Test
    fun allCurrentContractsAreVisibleByNameIncludingUnpaidHelp() {
        fundedSolo()
        send(CampaignVerb.CONFIRM, terms())
        draftsQueue += referral + mapOf("kind" to "FAVOR", "person" to "Соль", "asset" to "", "work" to "Показать брод")
        intent = "HIRE_OPENING"
        val next = say("Дина, кто поможет показать брод?")["activity"] as Map<*, *>
        send(CampaignVerb.CONFIRM, mapOf("contact" to next["contact"], "priceCp" to 0))
        topic = "MY_HIRES"
        val answer = ask("Кто сейчас работает на меня?")
        assertTrue(provider in answer && "Соль" in answer, answer)
        assertTrue("№1" in answer && "№2" in answer)
        assertFalse("service:" in answer)
        assertFalse("Соль" in messages.last())
        val query = HeroLine("p1", MoveKind.QUESTION, null, "Кто сейчас работает на меня?")
        val snapshot = saved()
        val almost = active(snapshot.copy(minute = 1439))
        assertEquals(listOf(1, 2), almost.map { it["number"] })
        assertEquals(listOf(200L, 0L), almost.map { it["priceCp"] })
        assertTrue(almost.all { it["remainingMinutes"] == 1L })
        assertTrue(active(snapshot.copy(minute = 1440)).isEmpty())
        assertEquals(answer, PersonalServiceLog(snapshot.copy(minute = 1439)).answer(query, false))
        val expired = PersonalServiceLog(snapshot.copy(minute = 1440)).answer(query, false)
        assertTrue("Действующих — 0" in expired && provider !in expired && "Соль" !in expired)
        val named = ask("Соль всё ещё помогает?")
        assertTrue("Соль" in named && provider !in named)
        assertEquals(4800L, run()["purseCp"])
    }

    @Test
    fun longTermsFitTheReplyAndEveryContractRemainsAvailableInTheJournal() {
        fundedSolo()
        val names = (1..8).map { "Мастер $it " + "я".repeat(50) }
        for (name in names) {
            draftsQueue += referral + mapOf("person" to name, "asset" to "с".repeat(80), "work" to "п".repeat(120))
            intent = "HIRE_OPENING"
            val offer = say(request)["activity"] as Map<*, *>
            send(CampaignVerb.CONFIRM, mapOf("contact" to offer["contact"], "priceCp" to 200))
        }
        topic = "MY_HIRES"
        val summary = ask("Кто на меня работает?")
        assertTrue(summary.length <= 600 && names.take(6).all { it in summary } && "Ещё 2" in summary)
        val log = run()["serviceLog"] as Map<*, *>
        assertEquals(8, log["total"])
        assertEquals(2, log["pages"])
        assertTrue(names.last() in log.toString())
        val snapshot = saved()
        val current = run().getValue("activeLog") as Map<*, *>
        assertEquals(8, current["total"])
        assertEquals(2, current["pages"])
        assertEquals(names.take(6), active(snapshot).map { it["person"] })
        assertEquals(names.drop(6), active(snapshot, 2).map { it["person"] })
        assertThrows(IllegalArgumentException::class.java) { active(snapshot, 3) }
        assertEquals(snapshot, saved())
    }

    private fun active(game: CampaignSessionV2, page: Int? = null): List<Map<*, *>> {
        val request = page?.let {
            val body = trialJson.createObjectNode().put("seat", "p1").put("expected", revision).put("activePage", it)
            requireNotNull(PersonalPageRequest.parse(body, "a".repeat(32)))
        }
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        val data = SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, DicePort { error("A read cannot roll dice") })
            game.publicView(engine, request)["activeLog"] as? Map<*, *>
        } ?: return emptyList()
        return (data["entries"] as List<*>).map { it as Map<*, *> }
    }
}
