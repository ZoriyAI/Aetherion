package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class MonkStrikeSpeechTest : CampaignMonkStrikeFixture() {
    @Test
    fun everyVariantExplainsThePriceAndGripInTheRequestedLanguage() {
        assertEquals(23, monkOrderKeys.size)
        for (key in monkOrderKeys) {
            val ru = requireNotNull(monkPrompt(key, RuleLanguage.RU))
            val en = requireNotNull(monkPrompt(key, RuleLanguage.EN))
            assertFalse(Regex("[A-Za-z]").containsMatchIn(ru))
            assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(en))
            assertEquals(key.startsWith("FLURRY_"), "1 очко" in ru && "1 Focus Point" in en)
            assertEquals(key.endsWith("_2H"), "двух руках" in ru && "two hands" in en)
            assertEquals("_DEX" in key, "Ловкость" in ru && "Dexterity" in en)
            assertEquals("_DIE" in key, "кость боевых искусств" in ru && "Martial Arts die" in en)
        }
    }

    @Test
    fun speechNeverPaysAndChangingTheAnswerCannotStartTheSecondStrike() {
        prepareStrikes()
        strikeBattle()
        val before = saved().battle
        action = "FLURRY_DEX_DIE"
        val ask = say("Начинаю Шквал ударов Ловкостью.")["answer"] as Narration
        assertEquals(NarrationKind.ASK, ask.kind)
        assertTrue("1 очко" in ask.reply && "Ловкость" in ask.reply)
        for (message in listOf("Не применяю Шквал ударов.", "А можно Шквал ударов?", "Второй удар Шквала ударов.")) {
            assertFalse("1 очко" in (say(message)["answer"] as Narration).reply)
        }
        assertEquals(before, saved().battle)
        miss("FLURRY_DEX_DIE")
        val waiting = saved().battle
        action = "FOLLOW_STR_FIXED"
        val line = HeroLine("p1", MoveKind.FREE, null, "I make the second strike using Strength.")
        val request = mapOf("line" to line, "confirmed" to true, "promptLocale" to "EN")
        val next = send(CampaignVerb.SPEAK, request)["answer"] as Narration
        assertTrue("no extra cost" in next.reply && "Strength" in next.reply)
        assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(next.reply))
        assertEquals(waiting, saved().battle)
        assertEquals(1, battle()["flurryRemaining"])
        assertEquals(1, left(Pool.FOCUS))
        miss("FOLLOW_STR_FIXED")
    }

    @Test
    fun dodgeAndTwoStrikesWorkTogetherUntilFocusIsSpent() {
        prepareStrikes()
        strikeBattle()
        repeat(2) {
            order("DODGE")
            miss("FLURRY_STR_FIXED")
            miss("FOLLOW_DEX_DIE")
            order("END_TURN")
            npc("END_TURN")
        }
        assertEquals(0, left(Pool.FOCUS))
        assertRejected(mapOf("order" to "FLURRY_DEX_DIE"))
        miss("BONUS_DEX_DIE")
        assertEquals(1, left(Pool.ACTION))
    }
}
