package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PersonalFactLogTest : LocalRoadFixture() {
    private fun log(view: Map<String, Any?> = run()): JsonNode = trialJson.valueToTree(view["factLog"])

    private fun aid(words: String, resident: String = "OPENING") {
        intent = "AID_" + resident
        say(words)
        vote()
    }

    private fun buy() {
        intent = "BUY"
        offer()
        send(CampaignVerb.CONFIRM, confirmation())
    }

    private fun visitBothDistricts() {
        fundedSolo()
        intent = "AID_OPENING"
        renderAid()
        send(CampaignVerb.CANCEL)
        intent = "BUY"
        offer()
        send(CampaignVerb.CANCEL)
        assertTrue(log().isNull)
        buy()
        aid("Поднимаю ящик")
        intent = "WALK"
        depart()
        vote()
        buy()
        aid("Собираю монеты", "SECOND")
        intent = "RETURN"
        destination = FIRST_PLACE
        say("Возвращаюсь на мост.")
        vote()
    }

    @Test
    fun personalHistoryIsOrderedByAcceptanceAcrossDistrictsAndRestoresWithoutAModel() {
        visitBothDistricts()
        val before = saved()
        val modelCalls = messages.size
        val data = log()
        assertEquals(4, data.path("total").asInt())
        val entries = data["entries"]
        assertEquals(listOf(4, 3, 2, 1), entries.map { it["number"].intValue() })
        assertEquals(listOf("Лада", "Ива", "Дина", "Дина"), entries.map { it["person"].textValue() })
        assertEquals(listOf("Рынок", "Рынок", "Мост", "Мост"), entries.map { it["place"].textValue() })
        assertEquals("Собираю монеты", entries.first()["words"].textValue())
        assertEquals("weapon:dagger", entries.last()["weapon"].textValue())
        assertEquals(200, entries.last()["priceCp"].intValue())
        assertEquals(before, saved())
        assertEquals(data, log(send(CampaignVerb.CONTINUE)))
        assertEquals(modelCalls, messages.size)
    }

    @Test
    fun anotherHeroCannotReadPrivateAidInRecentOrThroughAQuestionToTheBeneficiary() {
        assemble()
        aid("Вручаю конверт с кодом Малахит")
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        val peer = reveal("p2")
        val wire = trialJson.writeValueAsString(peer)
        assertFalse("Малахит" in wire, "private aid leaked via the wire")
        assertFalse("factLog" in peer)
        topic = "ASK_OPENING"
        val answer = ask("Дина, что я сделал для тебя?")
        assertFalse("Малахит" in answer, "another hero's private quote leaked through the witness")
        assertFalse("Малахит" in messages.last())
        aid("Придерживаю дверь")
        assertEquals(1, log()["total"].intValue())
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        assertTrue("Малахит" in ask("Дина, что я сделал для тебя?"))
        assertFalse("дверь" in log().toString())
    }

    @Test
    fun ownEarlierHelpIsNotSilentlyReplacedByMostRecentDeed() {
        fundedSolo()
        aid("Развязываю канат")
        aid("Зажигаю фонарь", "SECOND")
        topic = "MY_AID"
        val reply = ask("Что я сделал раньше?")
        assertTrue("2" in reply && "Мои покупки и помощь" in reply, reply)
        assertFalse("фонарь" in reply)
        topic = "MY_AID_AND_PURCHASES"
        val combined = ask("Помощь и покупки?")
        assertTrue(reply in combined && "фонарь" !in combined)
    }

    @Test
    fun transferKeepsReceiptWithBuyerEvenWhenPhysicalItemMoves() {
        begin()
        send(CampaignVerb.SHEET, cash())
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        send(CampaignVerb.SHEET, sheet)
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        buy()
        val receipt = log()
        assertEquals(1, receipt.path("total").asInt())
        val id = requireNotNull(saved().market).purchases.single().instanceId
        gear("OFFER", id, "to" to "p2")
        assertTrue(log(reveal("p2")).isNull)
        gear("ACCEPT", id)
        assertEquals(receipt, log(reveal("p1")))
        assertTrue(items().isEmpty())
    }
}
