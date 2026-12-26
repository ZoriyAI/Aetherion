package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignHistoryContextTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        val result = when (role) {
            StoryRole.ARCHITECT -> Setting("Мост", "Дина", "Ночлег", "Полдень", "Забытая зацепка", "Туман")
            StoryRole.ACTIVITY -> ActivityOffer("NONE", "")
            StoryRole.GM -> {
                val parsed = trialJson.readTree(context)
                contexts.add(parsed)
                if (parsed["current"]["kind"].textValue() == "QUESTION") {
                    Narration(NarrationKind.ANSWER, "ЛИЧНЫЙ ОТВЕТ", "")
                } else {
                    Narration(NarrationKind.SCENE, "Принято.", "Наблюдаемый итог.")
                }
            }
            else -> error("unexpected role $role")
        }
        trialJson.writeValueAsString(result)
    }

    @Test
    fun `reopening keeps early actor evidence decisions and recent context without a retrieval service`() {
        launch()
        send(
            CampaignVerb.SPEAK,
            mapOf("confirmed" to true, "line" to HeroLine(who, MoveKind.DECLINE, ThreadName.CENTRAL, "Отказываюсь от дела.")),
        )
        say("Предлагаю Дине помощь, не обещая результата.")
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        who = "p2"
        send(CampaignVerb.REVEAL)
        repeat(10) { say("Говорю о погоде $it") }
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        who = "p1"
        send(CampaignVerb.REVEAL)
        say("Что ты помнишь о моём предложении?")
        val context = contexts.last()
        assertEquals(6, context["recent"].size())
        val evidence = context["continuity"]["evidence"]
        assertEquals(listOf(1, 2), evidence.map { it["position"].intValue() })
        assertEquals("Предлагаю Дине помощь, не обещая результата.", evidence.last()["intention"]["words"].textValue())
        assertEquals("Наблюдаемый итог.", evidence.last()["outcome"]["development"].textValue())
        assertEquals("DECLINE", context["lastDecisions"]["p1"]["CENTRAL"].textValue())
        val choices = context["continuity"]["partyDecisions"]
        assertFalse(choices.has("SIDE"))
        assertTrue(choices["CENTRAL"]["accepted"].isEmpty)
        assertEquals("p1", choices["CENTRAL"]["declined"].single()["seat"].textValue())
        assertEquals(group.heroes[1].character, choices["CENTRAL"]["undecided"].single()["name"].textValue())
        assertFalse(context["world"].has("central"))
        assertFalse(context.toString().contains("Забытая зацепка"))
        assertFalse(context.has("sheets") || context.has("receipts") || context.has("previous"))
        assertEquals(12, context["continuity"]["publicHistorySize"].intValue())
    }

    @Test
    fun `positions stay distinct for identical text and projection is bounded by actors and threads`() {
        val initial = campaignDraft(group, gm)
        val same = Exchange(HeroLine("p1", MoveKind.FREE, null, "Слушаю."), Narration(NarrationKind.SCENE, "Тихо.", "Ветер."))
        val state = initial.copy(
            base = initial.base.copy(
                phase = CampaignPhase.PLAY,
                story = initial.base.story.copy(
                    history = List(100) {
                        same
                    },
                ),
            ),
        )
        val context = trialJson.valueToTree<JsonNode>(CampaignContinuity.context(state, same.hero))
        assertEquals(listOf(1, 94), context["evidence"].map { it["position"].intValue() })
        assertTrue(context["residentEncounters"].isEmpty)
        val reloaded = trialJson.readValue(trialJson.writeValueAsBytes(state), CampaignSessionV2::class.java)
        assertEquals(CampaignContinuity.context(state, same.hero), CampaignContinuity.context(reloaded, same.hero))
    }

    @Test
    fun `stored questions and answers do not become public continuity after reopening`() {
        launch()
        send(
            CampaignVerb.SPEAK,
            mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, "ЛИЧНЫЙ ВОПРОС")),
        )
        assertEquals("ЛИЧНЫЙ ОТВЕТ", (run()["answer"] as Narration).reply)
        say("Снова смотрю на мост.")
        val context = contexts.last().toString()
        assertFalse(context.contains("ЛИЧНЫЙ ВОПРОС") || context.contains("ЛИЧНЫЙ ОТВЕТ"))
        assertEquals(0, contexts.last()["continuity"]["publicHistorySize"].intValue())
        assertEquals(0, contexts.last()["recent"].size())
    }

    @Test
    fun `four seats and both threads remain bounded and preserve decision actor references`() {
        val company = group.copy(heroes = draft(4).heroes)
        val initial = campaignDraft(company, gm)
        val records = (0 until 100).map { index ->
            val seat = "p${index % 4 + 1}"
            val thread = ThreadName.entries[index / 4 % 2]
            Exchange(HeroLine(seat, MoveKind.DECLINE, thread, "Отказ $index"), Narration(NarrationKind.SCENE, "Принято.", "Тихо."))
        }
        val state = initial.copy(base = initial.base.copy(phase = CampaignPhase.PLAY, story = initial.base.story.copy(history = records)))
        val context = trialJson.valueToTree<JsonNode>(CampaignContinuity.context(state, records.first().hero))
        val evidence = context["evidence"]
        assertTrue(evidence.size() <= 16)
        assertEquals(setOf("p1", "p2", "p3", "p4"), evidence.map { it["intention"]["seat"].textValue() }.toSet())
        assertTrue(evidence.any { it["position"].intValue() == 1 })
        evidence.forEach {
            assertEquals(records[it["position"].intValue() - 1].hero, trialJson.treeToValue(it["intention"], HeroLine::class.java))
        }
    }
}
