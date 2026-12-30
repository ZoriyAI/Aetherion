package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ServiceValidationTest : ServiceFixture() {
    @Test
    fun fabricatedTermsRegenerateAndThenStopBeforeAnyDurableChange() {
        fundedSolo()
        val initial = saved()
        intent = "HIRE_OPENING"
        for (bad in listOf(
            referral + ("priceCp" to "1"),
            referral + ("kind" to "UNTRAINED"),
            referral + ("work" to "12 золотых"),
            referral + ("person" to " Дина "),
            referral + ("kind" to "service:" + "a".repeat(32)),
            referral + ("person" to "todo"),
            referral + ("work" to ""),
            referral + ("reply" to "Уже заплачено."),
        )) {
            repeat(2) { draftsQueue += bad }
            assertThrows(StorageFailure.Unavailable::class.java) { say(request) }
            assertEquals(initial, saved())
            assertTrue("validationError" in enquiries.last())
        }
        draftsQueue += referral + ("kind" to "TARIFF")
        draftsQueue += referral + ("kind" to "UNTRAINED") + ("asset" to "") + ("work" to "Носить ящики")
        val quote = terms()
        assertEquals(20L, quote["priceCp"])
        send(CampaignVerb.CONFIRM, quote)
        assertEquals(4980L, run()["purseCp"])
        assertFalse(enquiries.any { "purse" in it || secret in it })
    }

    @Test
    fun uncertaintyNoWitnessAndAnExcludedResidentDoNotTurnIntoAPurchase() {
        fundedSolo()
        topic = "HIRE_CLARIFY"
        assertTrue("У кого" in ask("Кто с лодкой?"))
        assertTrue("У кого" in ask("Не Дина, кто владеет лодкой?"))
        assertTrue(enquiries.isEmpty())
        intent = "HIRE_OPENING"
        for (kind in listOf("ASK", "NONE")) {
            draftsQueue += referral.mapValues { "" } + mapOf("kind" to kind, "reply" to "Данных нет.")
            val result = say(request)
            assertEquals("Данных нет.", (result["answer"] as Narration).reply)
            assertNull(result["activity"])
            assertNull(saved().services)
        }
    }

    @Test
    fun changingTheRequestAfterCancelMustReassessInsteadOfReopeningOldTerms() {
        fundedSolo()
        terms()
        send(CampaignVerb.CANCEL)
        draftsQueue += referral.mapValues { "" } + mapOf("kind" to "NONE", "reply" to "Мост закрыт.")
        val result = say("Дина, найми мне проводника на другой берег.")
        assertNull(result["activity"])
        assertEquals(2, enquiries.size)
        assertEquals(5000L, result["purseCp"])
        assertEquals("Мост закрыт.", (result["answer"] as Narration).reply)
    }
}
