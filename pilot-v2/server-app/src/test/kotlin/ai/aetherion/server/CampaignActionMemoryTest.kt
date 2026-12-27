package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignActionMemoryTest : CampaignRuntimeFixture() {
    private lateinit var context: JsonNode
    private lateinit var review: JsonNode
    private val message = "Встреча перенесена к лодочной станции."
    override val gm = StoryPort { role, input ->
        if (role == StoryRole.ACCOUNT_REVIEW) {
            if (trialJson.readTree(input).path("scopeOnly").asBoolean()) return@StoryPort """{"scope":"PLAY"}"""
            review = trialJson.readTree(input)
            return@StoryPort """{"3":"SET","2":"SET","purpose":"NEW"}"""
        }
        if (role != StoryRole.GM) return@StoryPort super.gm.propose(role, input)
        context = trialJson.readTree(input)
        val line = context["current"]
        val result = when {
            line["kind"].asText() == "QUESTION" -> Narration(NarrationKind.ANSWER, "Скрытая подсказка.", "")
            line["words"].asText() == "Предлагаю встретиться." ->
                Narration(NarrationKind.SCENE, "Условный знак — Пёстрый парус.", "Место встречи у мельницы.")
            line["words"].asText() == "Проверяю место." ->
                Narration(NarrationKind.SCENE, "Старая мельница закрыта.", "Пёстрый парус. $message")
            else -> Narration(NarrationKind.SCENE, "Слышны шаги.", "Светает.")
        }
        trialJson.writeValueAsString(result)
    }

    @Test
    fun anActionByAnotherSeatFindsBothOriginalAndCorrectionAfterTwoBreaks() {
        reply = "NONE"
        launch()
        say("Первым делом смотрю на воду.")
        say("Предлагаю встретиться.")
        send(CampaignVerb.CONTINUE)
        say("Проверяю место.")
        repeat(10) { say("Проверяю фонарь $it.") }
        send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "Личная догадка?")))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.CONTINUE)
        val words = "Пришёл к месту встречи и показываю знак «ПЕСТРЫЙ ПАРУС»."
        val line = HeroLine(who, MoveKind.FREE, null, words)
        lateinit var state: CampaignSessionV2
        useStore { state = trialJson.readValue(requireNotNull(it.load(base)).payload, CampaignSessionV2::class.java) }
        val evidence = trialJson.valueToTree<JsonNode>(CampaignContinuity.context(state, line))["evidence"]
        say(words)
        assertEquals(listOf(2, 3), review["accounts"].map { it["position"].intValue() })
        assertFalse("Личная догадка" in review.toString() || "Скрытая подсказка" in review.toString())
        assertEquals(3, context.at("/accountFocus/position").intValue())
        assertEquals("Пёстрый парус. $message", context.at("/accountFocus/development").asText())
        assertFalse("мельницы" in context.toString())
        assertEquals(listOf(2, 3), evidence.map { it["position"].asInt() })
        assertTrue(evidence.all { it["intention"]["seat"].asText() == "p1" })
        assertEquals("Пёстрый парус. $message", evidence.last()["outcome"]["development"].asText())
        assertFalse(message in context["recent"].toString())
        assertFalse("Личная догадка" in context.toString() || "Скрытая подсказка" in context.toString())
    }

    private fun select(words: String, kind: MoveKind, vararg phrases: String): List<Int> {
        val records = (phrases.toList() + List(10) { "The grey roof" }).mapIndexed { index, phrase ->
            val hero = HeroLine("p1", MoveKind.FREE, null, phrase)
            IndexedValue(index, Exchange(hero, Narration(NarrationKind.SCENE, "Quiet.", "No change.")))
        }
        val line = HeroLine("p2", kind, null, words)
        return PublicHistoryLookup.select(line, records, emptyList(), emptyList()).excerpts.map { it.index }.sorted()
    }

    @Test
    fun theMostRecentUpdateCannotBeCrowdedOutByVerboseOlderMatches() {
        val drafts = arrayOf("Bronze compass on the palace terrace", "Bronze compass on the terrace", "Bronze compass now at the inn")
        for (kind in listOf(MoveKind.FREE, MoveKind.QUESTION)) {
            assertEquals(listOf(0, 2), select("I bring the BRONZE compass to the palace terrace.", kind, *drafts))
        }
    }

    @Test
    fun aPairInTwoOfFourScenesCanFindTheUpdateButNotTheRefrain() {
        val phrases = listOf("Cobalt mirror", "Cobalt mirror moved", "East", "West")
        val records = phrases.mapIndexed { i, phrase ->
            val hero = HeroLine("p1", MoveKind.FREE, null, phrase)
            IndexedValue(i, Exchange(hero, Narration(NarrationKind.SCENE, "Grey roof", "Quiet.")))
        }
        for (kind in listOf(MoveKind.FREE, MoveKind.QUESTION)) {
            val line = HeroLine("p2", kind, null, "Cobalt mirror")
            assertEquals(listOf(1, 0), PublicHistoryLookup.select(line, records, emptyList(), emptyList()).excerpts.map { it.index })
            val common = line.copy(words = "Grey roof")
            assertTrue(PublicHistoryLookup.select(common, records, emptyList(), emptyList()).excerpts.isEmpty())
        }
    }

    @Test
    fun oneTermRepeatedOrCommonSceneryCannotSelectAnOldAction() {
        val text = "Bronze compass"
        for (request in listOf("Bronze bronze", "BRONZE grey roof", "bronzes compass", "Grey roof")) {
            assertTrue(select(request, MoveKind.FREE, text).isEmpty())
        }
        assertEquals(listOf(0), select("I bring a bronze compass", MoveKind.FREE, text))
        assertEquals(listOf(0), select("Bronze?", MoveKind.QUESTION, text))
    }
}
