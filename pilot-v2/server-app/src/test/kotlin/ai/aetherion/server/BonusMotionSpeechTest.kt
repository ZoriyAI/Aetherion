package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BonusMotionSpeechTest : CampaignBonusMovementFixture() {
    @Test
    fun allSixPromptsStateTheBonusActionAndPaidChoicesStateThePriceInBothLanguages() {
        assertEquals(bonusMovementOrders, bonusPhrasesRu.keys)
        assertEquals(bonusMovementOrders, bonusPhrasesEn.keys)
        for (key in bonusMovementOrders) {
            val ru = partyPrompt(key) { null }
            val en = partyPromptEn(key) { null }
            assertTrue("бонусное действие" in ru)
            assertTrue("Bonus Action" in en && bonusPhrasesEn.getValue(key) in duelClarificationEn(BattleOrder.valueOf(key)))
            assertEquals(key.endsWith("_FOCUS"), "1 очко" in ru)
            assertEquals(key.endsWith("_FOCUS"), "1 Focus Point" in en)
            assertFalse(Regex("[A-Za-z]").containsMatchIn(ru))
            assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(en))
        }
    }

    @Test
    fun askingAboutAnUpgradeOrRefusingItCannotBecomeAParleyOrSpend() {
        prepareMotion(ClassBasis.MONK, party = true)
        val before = saved().party
        action = "STEP_OF_WIND_FOCUS"
        val yes = say("Использую Поступь ветра с усилением.")
        assertTrue("1 очко сосредоточенности" in (yes["answer"] as Narration).reply)
        for (words in listOf("Не трачу на Поступь ветра.", "Терпеливая оборона или Поступь ветра?", "Применяю Терпеливую оборону.")) {
            assertFalse("1 очко" in (say(words)["answer"] as Narration).reply)
        }
        action = "PARLEY:resident:opening"
        assertFalse(say("Я не применяю Поступь ветра.").containsKey("parley"))
        assertEquals(before, saved().party)
        assertEquals(2, left(Pool.FOCUS))
        assertEquals(1, left(Pool.BONUS_ACTION))
        assertEquals(1, left(Pool.FOCUS, order("STEP_OF_WIND_FOCUS")))
    }

    @Test
    fun englishRogueClarificationDoesNotSpendOrMixLanguages() {
        prepareMotion(ClassBasis.ROGUE)
        action = "CUNNING_DISENGAGE"
        val before = saved().battle
        val line = HeroLine("p1", MoveKind.FREE, null, "I Disengage with Cunning Action.")
        val input = mapOf("confirmed" to true, "line" to line, "promptLocale" to "EN")
        val answer = send(CampaignVerb.SPEAK, input)["answer"] as Narration
        assertEquals(NarrationKind.ASK, answer.kind)
        assertTrue("Cunning Action to Disengage" in answer.reply)
        assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(answer.reply))
        assertEquals(before, saved().battle)
        assertEquals(1, left(Pool.BONUS_ACTION))
    }
}
