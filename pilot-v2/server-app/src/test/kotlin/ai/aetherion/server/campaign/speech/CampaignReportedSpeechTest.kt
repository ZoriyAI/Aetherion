package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignReportedSpeechTest : AccountReviewFixture() {
    private val testimony = "Лодочник опускает весло. «Медный колокол забрали вчера»."

    private fun afterBreak() {
        assemble(2)
        firstOffer = SceneOffer("SCENE", "Девочка слышала медный колокол за рекой.", "Отголосок затих.")
        say("Смотрю на круги на воде.")
        firstOffer = SceneOffer("SCENE", testimony, "За мостом загорелся фонарь.")
        say("Кто сегодня здесь был?")
        firstOffer = SceneOffer("ANSWER", "Личный ответ про медный колокол.", "")
        send(
            CampaignVerb.SPEAK,
            mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "Личный вопрос про медный колокол.")),
        )
        send(CampaignVerb.CONTINUE)
        repeat(3) {
            scene = "Ветер шевелит воду."
            say("Жду у причала.")
        }
        requests.clear()
    }

    @Test
    fun aReportRemainsAttributableAcrossReopenAndRepairButIsNotAnAgreement() {
        afterBreak()
        assessment = """{"2":"REPORT","1":"OTHER","purpose":"NEW"}"""
        val previous = saved().base.story.history
        firstOffer = SceneOffer("ANSWER", "Несостоявшийся ответ.", "")
        scene = "Лодочник мнётся, глядя на берег."
        say("Ты говорил, что медный колокол увезли. Как тогда он мог звучать?")
        val prompts = requests.filter { it.first == "GM" }.map { it.second }
        assertEquals(2, prompts.size)
        for (prompt in prompts) {
            assertEquals("""{"status":"REPORT"}""", prompt.required("accountFocus").toString())
            val source = prompt.required("reportedSpeech").single()
            assertEquals(setOf("position", "reply"), source.fieldNames().asSequence().toSet())
            assertEquals(2, source.required("position").intValue())
            assertEquals(testimony, source.required("reply").textValue())
            assertFalse(prompt.path("recent").any { it.at("/gm/reply").asText() == testimony })
            assertFalse(prompt.has("resumeAccount"))
            assertFalse("Несостоявшийся ответ" in prompt.toString())
            assertFalse("Личный" in prompt.toString())
        }
        assertTrue(prompts.last().path("worldResponseOnly").asBoolean())
        assertEquals(previous, saved().base.story.history.dropLast(1))
    }

    @Test
    fun ordinaryRepairKeepsTheOlderReplyAsWellAsItsSeparateVisibleConsequence() {
        afterBreak()
        firstOffer = SceneOffer("ANSWER", "Брак.", "")
        scene = "Лодочник проверяет уключины."
        say("Указываю на вёсла.")
        val prompts = requests.filter { it.first == "GM" }.map { it.second }
        val first = prompts.first().required("recent")
        assertEquals(2, prompts.size)
        assertEquals(5, first.size())
        assertEquals(testimony, first.at("/1/gm/reply").textValue())
        assertEquals(first, prompts.last().required("recent"))
        assertFalse(prompts.any { "Личный" in it.toString() })
    }

    @Test
    fun publicRepliesFollowStoryPositionsInsteadOfModelKeyOrder() {
        afterBreak()
        val history = saved().base.story.history
        assessment = """{"2":"REPORT","1":"REPORT","purpose":"NEW"}"""
        scene = "Лодочник медлит."
        say("Хочу выяснить, куда унесли медный колокол.")
        val prompt = requests.last().second
        val reported = prompt.required("reportedSpeech")
        assertEquals(listOf(1, 2), reported.map { it.required("position").intValue() })
        assertEquals(history.take(2).map { it.gm.reply }, reported.map { it.required("reply").textValue() })
        assertFalse(prompt.has("resumeAccount"))
        assertFalse(reported.toString().contains("Отголосок затих."))
    }

    @Test
    fun aReportedVersionCannotDisplaceAConfirmedTermOrCancellation() {
        afterBreak()
        val game = saved()
        val history = game.base.story.history
        for (status in listOf("SET", "CANCEL")) {
            assessment = """{"2":"REPORT","1":"$status","purpose":"NEW"}"""
            val line = HeroLine("p1", MoveKind.FREE, null, "Чем медный колокол отличается от старого?")
            val review = CampaignAccountReview(game, line, gm)
            val context = trialJson.writeValueAsString(mapOf("continuity" to review.fields, "recent" to history))
            val focused = trialJson.readTree(review.focus(context))
            assertEquals(status, focused.at("/accountFocus/status").asText())
            assertFalse(focused.has("reportedSpeech") || testimony in focused.toString())
        }
    }
}
