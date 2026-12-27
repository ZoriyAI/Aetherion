package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignWitnessChoiceTest : LocalAccountsFixture() {
    private fun helpAndReturn() {
        fundedSolo()
        intent = "AID_OPENING"
        renderAid()
        vote()
        send(CampaignVerb.CONTINUE)
        intent = "WALK"
        depart()
        vote()
        back()
        vote()
        assertEquals(FIRST_PLACE, saved().here())
    }

    @Test
    fun explicitlyExcludedRecipientCannotSpeakAfterAVisitElsewhere() {
        helpAndReturn()
        val before = saved()
        for (words in listOf("Not speaking to Дина. Who saw my help?", "Спрашиваю всех, кроме Дина. Кто видел помощь?")) {
            for (forced in listOf("ASK_OPENING", "MY_AID", "NEWS_OPENING", "HIRE_OPENING")) {
                topic = forced
                assertThrows(StorageFailure.Unavailable::class.java) { ask(words) }
                assertEquals(before, saved())
                val data = trialJson.readTree(messages.last())
                assertFalse(data.path("memoryTopics").has(forced))
                assertFalse(data.path("serviceTopics").has(forced))
                assertFalse(data.path("newsTopics").has(forced))
                assertFalse("свёрток" in data.toString() || secret in data.toString())
            }
        }
        topic = "ASK_OPENING"
        assertTrue("свёрток" in ask("Дина, что я сделал для тебя?"))
        topic = "ASK_SECOND"
        assertFalse("свёрток" in ask("Лев, а ты видел мою помощь?"))
    }

    @Test
    fun aNamedListenerCanAnswerEvenWhenAnotherIsExplicitlyExcluded() {
        helpAndReturn()
        val words = "Не Лев, а Дина, кто тебе помог и что нового?"
        topic = "ASK_OPENING"
        assertTrue("свёрток" in ask(words))
        topic = "NEWS_OPENING"
        assertTrue(secret in ask(words))
        val hearing = requireNotNull(saved().placeHistory).hearings.single()
        assertEquals(ResidentKey.OPENING, hearing.witness)
        assertEquals(FIRST_PLACE, hearing.place)
        assertEquals(setOf("HIRE_OPENING"), trialJson.readTree(messages.last())["serviceTopics"].fieldNames().asSequence().toSet())
    }

    @Test
    fun aModelCannotChooseAWitnessWhenTheSpeakerDoesNot() {
        helpAndReturn()
        for (words in listOf("Кто помнит мою помощь?", "Дина, Лев, кто видел помощь?")) {
            val before = saved()
            topic = "ASK_OPENING"
            assertThrows(StorageFailure.Unavailable::class.java) { ask(words) }
            assertEquals(before, saved())
        }
        topic = "MY_AID"
        assertTrue("свёрток" in ask("Как я помог?"))
    }
}
