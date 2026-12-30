package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PersonalServiceLogTest : CommissionFixture() {
    private fun both() {
        fundedSolo()
        hire()
        send(CampaignVerb.CONFIRM, propose())
        draftsQueue += referral + ("person" to "Лиза")
        intent = "HIRE_SECOND"
        val quote = say("Лев, хочу нанять второго перевозчика.")["activity"] as Map<*, *>
        send(CampaignVerb.CONFIRM, mapOf("contact" to quote["contact"], "priceCp" to 200))
        intent = "WORK"
        decision = ready + mapOf("recipient" to "SECOND", "minutes" to "1")
        val work = say("Лиза, перевези доски. Получатель — Лев.")["activity"] as Map<*, *>
        send(CampaignVerb.CONFIRM, mapOf("hire" to work["hire"], "recipient" to "resident:second", "minutes" to 1))
    }

    @Test
    fun allPersonalReceiptsReopenWithStableNumbersAndEarliestDeadlinesFirst() {
        both()
        val log = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(run()["serviceLog"])
        assertEquals(4, log.path("total").asInt())
        assertEquals(2, log.path("running").asInt())
        assertEquals(listOf(2, 1, 2, 1), log.path("entries").map { it["number"].intValue() })
        assertEquals(listOf("WORK", "WORK", "HIRE", "HIRE"), log["entries"].map { it["kind"].textValue() })
        assertEquals(listOf("Лев", "Дина"), log["entries"].take(2).map { it["beneficiary"].textValue() })
        assertFalse(log.toString().contains("resident:"))
        assertEquals(log, trialJson.valueToTree(send(CampaignVerb.CONTINUE)["serviceLog"]))
        waitAnHour()
        val done = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(run()["serviceLog"])
        assertEquals(0, done["running"].intValue())
        assertEquals(listOf("WORK", "HIRE", "WORK", "HIRE"), done["entries"].map { it["kind"].textValue() })
        assertEquals(listOf(2, 2, 1, 1), done["entries"].map { it["number"].intValue() })
    }

    @Test
    fun questionAboutEarlierWorkerIsNotAnsweredWithTheLatestOne() {
        both()
        messages.clear()
        topic = "MY_WORK"
        val result = ask("Как там Нила справляется?")
        assertTrue(provider in result && "Дина" in result && "Лиза" !in result)
        assertTrue("2" in ask("А что с моими поручениями?"))
        topic = "MY_HIRES"
        val contract = ask("Нила ещё нанята?")
        assertTrue(provider in contract && "Лиза" !in contract)
        assertTrue("2" in ask("Сколько договоров я заключил?"))
        assertTrue("Лиза" !in messages.last())
    }
}
