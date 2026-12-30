package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSurgeSpeechTest : CampaignSurgeFixture() {
    @Test
    fun duelPreservesTheOriginalEnglishReceiptAndOnlyAnExplicitOrderSpends() {
        prepare()
        action = "ACTION_SURGE"
        val before = run()
        val text = input("I use Action Surge.")
        val command = cmd(CampaignVerb.SPEAK, text)
        val result = send(CampaignVerb.SPEAK, text)
        assertTrue("Action Surge" in english(result))
        assertEquals(before["battle"], result["battle"])
        assertEquals(before["runtime"], result["runtime"])
        val calls = modelCalls.toList()
        assertEquals(result, run(command))
        val changed = command.copy(input = trialJson.valueToTree(text + ("promptLocale" to "RU")))
        assertThrows(StorageFailure.Conflict::class.java) { run(changed) }
        assertEquals(calls, modelCalls)
        assertFalse("Action Surge" in english(send(CampaignVerb.SPEAK, input("Do I have Action Surge?"))))
        val russian = say("Использую Всплеск действий.")
        assertTrue("Всплеска действий" in (russian["answer"] as Narration).reply)
        assertEquals(1, stock()["left"])
        assertEquals(0, stock(order("ACTION_SURGE"))["left"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun partyAsksInTheSelectedLanguageAndARejectOrAmbiguousPhraseDoesNotGetAnAction() {
        prepare(party = true)
        action = "ACTION_SURGE"
        val before = saved().party
        val yes = send(CampaignVerb.SPEAK, input("Activate Action Surge."))
        assertTrue("Action Surge" in english(yes))
        for (words in listOf("Do not use Action Surge", "Second Wind or Action Surge", "Can I use Action Surge?")) {
            assertFalse("Action Surge" in english(send(CampaignVerb.SPEAK, input(words))))
        }
        action = "PARLEY:resident:opening"
        val denial = say("Не применяю Всплеск действий.")
        assertFalse(denial.containsKey("parley"))
        assertEquals(before, saved().party)
        assertEquals(1, stock()["left"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun localeCannotWidenTheCommandOrQuestionSchemaOrAffectTheModel() {
        prepare()
        val before = saved()
        val calls = modelCalls.toList()
        val question = HeroLine("p1", MoveKind.QUESTION, null, "What is happening?")
        for (bad in listOf("EN-us", "en", true, listOf("EN"), null, 5)) {
            reject(input("I dodge.") + ("promptLocale" to bad))
        }
        reject(input("I dodge.") + ("line" to question))
        reject(input("I dodge.") + ("actor" to "p1"))
        val ordinary = cmd(CampaignVerb.SPEAK, input("I dodge."))
        assertThrows(IllegalArgumentException::class.java) { ordinary.line() }
        assertEquals(calls, modelCalls)
        assertEquals(before, saved())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun englishTargetNamesArePreservedAndUnknownOrMissingTargetsAreNeverInvented() {
        assertTrue("Дарина" in partyPromptEn("WEAPON:resident:opening") { "Дарина" })
        assertTrue("two-handed" in partyPromptEn("PUSH5_2H:resident:opening") { "Dina" })
        assertEquals(partyPromptEn(null) { null }, partyPromptEn("WEAPON:resident:opening") { null })
        assertTrue("Dodge" in duelClarificationEn(BattleOrder.DODGE))
    }

    private fun reject(input: Map<String, Any?>) {
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.SPEAK, input)) }
    }

    private fun input(words: String) = mapOf(
        "confirmed" to true,
        "line" to HeroLine("p1", MoveKind.FREE, null, words),
        "promptLocale" to "EN",
    )

    private fun english(view: Map<String, Any?>): String {
        val answer = view["answer"] as Narration
        assertEquals(NarrationKind.ASK, answer.kind)
        assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(answer.reply))
        return answer.reply
    }
}
