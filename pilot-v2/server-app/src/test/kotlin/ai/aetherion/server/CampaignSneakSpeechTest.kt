package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** TACTIC may suggest movement even when a speaker is only discussing a class feature. */
internal class CampaignSneakSpeechTest : CampaignSneakFixture() {
    @Test
    fun discussingAnOptionalHitRiderCannotBecomeARetreatOrSpendAnything() {
        openParty()
        action = "RETREAT:resident:opening"
        val before = saved()
        val words = listOf(
            "Я не применяю Коварную атаку.",
            "Можно ли добавить Коварную атаку задним числом?",
            "I decline Sneak Attack.",
            "Can I add Sneak Attack afterwards?",
        )
        words.forEachIndexed { index, text ->
            val english = index >= 2
            val line = HeroLine("p1", MoveKind.FREE, null, text)
            val input = mapOf("line" to line, "confirmed" to true, "promptLocale" to if (english) "EN" else "RU")
            send(CampaignVerb.SPEAK, input)
            val after = saved()
            val answer = requireNotNull(after.base.answer)
            assertEquals(NarrationKind.ASK, answer.kind)
            assertTrue(answer.reply.contains(if (english) "Sneak Attack" else "Коварн"))
            assertTrue(answer.reply.none { if (english) it in 'А'..'я' else it in 'A'..'z' })
            assertEquals(before.party, after.party)
            assertEquals(before.actors, after.actors)
            assertEquals(before.residents, after.residents)
            assertEquals(before.minute, after.minute)
            assertTrue(faces.isEmpty())
        }
    }
}
