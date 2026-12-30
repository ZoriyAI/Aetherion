package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class ServiceFixture : LocalAccountsFixture() {
    protected val provider = "Нила"
    protected val enquiries = mutableListOf<String>()
    protected val referral = mapOf(
        "kind" to "SKILLED",
        "person" to provider,
        "work" to "Перевозить грузы",
        "asset" to "Грузовая лодка",
        "reply" to "",
    )
    protected val draftsQueue = ArrayDeque<Map<String, String>>()
    protected val request = "Дина, хочу нанять владельца лодки для перевозки груза."

    override val gm = StoryPort { role, context ->
        val info = trialJson.readTree(context)
        if (role == StoryRole.ARCHITECT && info.path("serviceInquiry").asBoolean()) {
            enquiries += context
            val old = info.path("contacts").fieldNames().asSequence().firstOrNull()
            val answer = draftsQueue.removeFirstOrNull() ?: if (old == null) {
                referral
            } else {
                referral.mapValues {
                    if (it.key == "kind") old else ""
                }
            }
            trialJson.writeValueAsString(answer)
        } else {
            super.gm.propose(role, context)
        }
    }

    protected fun terms(): Map<String, Any> {
        intent = "HIRE_OPENING"
        val quote = say(request)["activity"] as Map<*, *>
        assertEquals("HIRE", quote["kind"].toString())
        assertEquals(provider, quote["person"])
        assertEquals("Дина", quote["witness"])
        return mapOf("contact" to requireNotNull(quote["contact"]), "priceCp" to requireNotNull(quote["priceCp"]))
    }
}

internal class CampaignServiceTest : ServiceFixture() {
    @Test
    fun introductionAndQuoteSurviveCancellationButOnlyExplicitConfirmationPaysOnce() {
        fundedSolo()
        val original = saved()
        topic = "HIRE_OPENING"
        assertTrue(provider in ask("Дина, кто владеет лодкой?"))
        assertNull(run()["activity"])
        val quote = terms()
        assertEquals(200L, quote["priceCp"])
        assertEquals(5000L, run()["purseCp"])
        send(CampaignVerb.CANCEL)
        val inquiries = enquiries.size
        assertEquals(quote, terms())
        assertEquals(inquiries, enquiries.size)
        val op = cmd(CampaignVerb.CONFIRM, quote)
        val result = send(CampaignVerb.CONFIRM, quote)
        assertEquals(result, run(op))
        assertEquals(4800L, run()["purseCp"])
        assertEquals(original.equipped, saved().equipped)
        assertEquals(original.pack, saved().pack)
        assertEquals(original.minute, saved().minute)
        val receipt = run().getValue("lastHire") as Map<*, *>
        assertEquals(provider, receipt["person"])
        assertEquals(200L, receipt["priceCp"])
        assertEquals(1440L, receipt["remainingMinutes"])
        topic = "MY_HIRES"
        assertTrue(provider in ask("Кто работает на меня?"))
        assertTrue(messages.none { provider in it })
        val first = trialJson.readTree(enquiries.first())
        assertEquals(group.premise, first.path("premise").textValue())
        assertFalse(first.has("present"))
        assertTrue(group.heroes.none { it.character in enquiries.first() })
    }

    @Test
    fun onlyAnAffordableOfferForTheCurrentClientCanBeApproved() {
        begin()
        send(CampaignVerb.SHEET, cash())
        val quote = terms()
        val before = saved()
        val invalid = listOf(
            quote + ("priceCp" to 0),
            quote + ("priceCp" to "200"),
            quote + ("priceCp" to 200.0),
            quote + ("contact" to "service:" + "b".repeat(32)),
            quote + ("seat" to "p2"),
        )
        invalid.forEach {
            assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, it) }
            assertEquals(before, saved())
        }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.PASS, mapOf("next" to "p2")) }
        send(CampaignVerb.CONFIRM, quote)
        assertNull(say(request)["activity"])
        assertEquals(4800L, run()["purseCp"])
        assertEquals(1, saved().services?.contracts?.size)
        assertFalse(provider in send(CampaignVerb.PASS, mapOf("next" to "p2")).toString())
        assertFalse(provider in reveal("p2").toString())
        send(CampaignVerb.SHEET, cash())
        assertEquals(5000L, run()["purseCp"])
        topic = "MY_HIRES"
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Кого я наняла?") }
        assertFalse(provider in messages.last())
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        assertTrue(provider in ask("Кого я наняла?"))
        val final = saved()
        useStore { assertEquals(final, CampaignChronicle.restore(it.history(base, 0, revision))) }
    }
}

internal class CampaignServiceDurationAndFundsTest : ServiceFixture() {
    @Test
    fun skillAndTradeSpendTheSameFundsAcrossReopens() {
        fundedSolo()
        val quote = terms()
        send(CampaignVerb.CONFIRM, quote)
        intent = "BUY"
        proposed = "weapon:rapier"
        offer()
        send(CampaignVerb.CONFIRM, confirmation(2500))
        assertEquals(2300L, run()["purseCp"])
        vendor = "SECOND"
        offer()
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, confirmation(2500)) }
        send(CampaignVerb.CANCEL)
        assertEquals(2300L, run()["purseCp"])
    }

    @Test
    fun noFundsAllowsADirectFavorButNotASilentDebt() {
        launch()
        intent = "HIRE_OPENING"
        val declined = say(request)
        assertNull(declined["activity"])
        assertTrue("не хватает" in declined["answer"].toString())
        assertTrue(saved().services?.contracts.orEmpty().isEmpty())
        draftsQueue += referral + mapOf("kind" to "FAVOR", "person" to "Соль", "asset" to "", "work" to "Объяснить путь")
        val favor = say("Дина, кто поможет объяснить путь?")["activity"] as Map<*, *>
        assertEquals(0L, favor["priceCp"])
        assertFalse("purseCp" in send(CampaignVerb.CONFIRM, mapOf("contact" to favor["contact"], "priceCp" to 0)))
        assertEquals(1, saved().services?.contracts?.size)
    }

    @Test
    fun contractFollowsOnlyGameTimeAcrossVisitsAndCanBeRenewedAtTheDayBoundary() {
        fundedSolo()
        send(CampaignVerb.CONFIRM, terms())
        intent = "WALK"
        depart()
        vote()
        topic = "MY_HIRES"
        assertTrue("1438" in ask("Сколько осталось?"))
        assertEquals(1438L, (run()["lastHire"] as Map<*, *>)["remainingMinutes"])
        back()
        vote()
        destination = ""
        intent = "SHORT"
        repeat(24) {
            say("Отдохну.")
            vote()
            send(CampaignVerb.REST_FINISH)
        }
        assertTrue("истёк" in ask("Договор ещё действует?"))
        send(CampaignVerb.CONFIRM, terms())
        assertEquals(4600L, run()["purseCp"])
        assertEquals(2, saved().services?.contracts?.size)
    }
}
