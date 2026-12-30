package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignPublicHistoryLookupTest : CampaignRuntimeFixture() {
    private lateinit var context: JsonNode
    override val gm = StoryPort { role, input ->
        if (role == StoryRole.ACTIVITY) {
            trialJson.writeValueAsString(ActivityOffer("NONE", ""))
        } else if (role != StoryRole.GM) {
            super.gm.propose(role, input)
        } else {
            context = trialJson.readTree(input)
            val line = context["current"]
            val result = when {
                line["kind"].asText() == "QUESTION" -> Narration(NarrationKind.ANSWER, "Личный ответ.", "")
                line["words"].asText() == "Уточняю место встречи." ->
                    Narration(NarrationKind.SCENE, "Сначала — Пёстрый причал.", "Встреча перенесена в Камышовый затон.")
                else -> Narration(NarrationKind.SCENE, "Слышно море.", "Волна отступила.")
            }
            trialJson.writeValueAsString(result)
        }
    }

    private fun ask(words: String) {
        send(CampaignVerb.SPEAK, mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, words)))
    }

    private fun evidence(): JsonNode = context["continuity"]["evidence"]

    @Test
    fun secondEveningRestoresTheActualMiddleOutcomeAcrossHandoffWithoutVectors() {
        launch()
        say("Вхожу в порт.")
        say("Уточняю место встречи.")
        repeat(10) { say("Смотрю на волны $it.") }
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.CONTINUE)
        ask("Что было решено про ПЕСТРЫЙ ПРИЧАЛ?")
        assertEquals(6, context["recent"].size())
        assertFalse(context["recent"].toString().contains("Камышовый"))
        assertEquals(2, evidence().single()["position"].asInt())
        assertEquals("Встреча перенесена в Камышовый затон.", evidence().single()["outcome"]["development"].asText())
        assertEquals("p1", evidence().single()["intention"]["seat"].asText())
        assertFalse(context.has("recalled"))
        ask("Почему именно Камышовый?")
        assertEquals(2, evidence().single()["position"].asInt())
        ask("Откуда эта волна?")
        assertTrue(evidence().isEmpty)
        assertFalse(context.toString().contains("Личный ответ."))
    }

    @Test
    fun matchingIsBoundedChronologicalAndCannotResurrectUnrelatedFragments() {
        launch()
        say("Приветствую часового.")
        repeat(3) { say("Записываю пароль Сереброкрыл, вариант $it.") }
        repeat(13) { say("Смотрю на волны $it.") }
        ask("Кто сказал «СЕРЕБРОКРЫЛ»?")
        assertEquals(listOf(1, 3, 4, 11), evidence().map { it["position"].asInt() })
        ask("Сереброкрылый?")
        assertEquals(listOf(1, 11), evidence().map { it["position"].asInt() })
        say("СЕРЕБРОКРЫЛ")
        assertEquals(listOf(1, 11), evidence().map { it["position"].asInt() })
    }
}
