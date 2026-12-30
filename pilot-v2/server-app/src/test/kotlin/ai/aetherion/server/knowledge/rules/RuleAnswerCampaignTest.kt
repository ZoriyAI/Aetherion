package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RuleAnswerCampaignTest : CombatFixture() {
    @Test
    fun namedRuleNeedsNeitherWitnessNorModelAndDoesNotChangeTheWorld() {
        val battle = CampaignBattle(catalog, DicePort { error("a question cannot roll") })
        val state = preparedReferenceSession(battle)
        val model = StoryPort { role, _ -> error("Unexpected model call: $role") }
        val speech = CampaignSpeech(model, null, battle, DraftAudit.NONE, GmReferences(catalog) { true })
        for (words in listOf("Как работает Topple?", "How does Опрокидывание work?")) {
            val line = HeroLine("p1", MoveKind.QUESTION, null, words)
            val cmd = CampaignCommand(
                "0".repeat(32),
                0,
                "p1",
                CampaignVerb.SPEAK,
                trialJson.valueToTree(mapOf("confirmed" to false, "line" to line)),
            )
            val after = speech.propose(CampaignId("gm-reference-test"), state, cmd)
            val result = requireNotNull(after.base.answer)
            assertEquals(state, after.copy(base = after.base.copy(answer = state.base.answer)))
            assertEquals(NarrationKind.ANSWER, result.kind)
            assertEquals("", result.development)
            val pair = after.publicView(battle)["ruleAnswer"] as Map<*, *>
            val handoff = after.copy(base = after.base.copy(phase = CampaignPhase.HANDOFF))
            assertEquals(setOf("revision", "phase", "seat"), handoff.publicView(battle).keys)
            val english = words.startsWith("How")
            assertEquals(result.reply, pair[if (english) "EN" else "RU"])
            assertTrue((if (english) "Topple" else "Опрокидывание") in result.reply)
            assertFalse(Regex(if (english) "[а-яА-ЯёЁ]" else "[a-zA-Z]").containsMatchIn(result.reply))
        }
    }

    @Test
    fun publishedWagesStayBilingualInAMarketWithoutAdmittingAModelQuote() {
        val battle = CampaignBattle(catalog, DicePort { error("lookup rolled") })
        val market = CampaignMarket(mapOf("p1" to StartingFunds(true, false)), emptyList(), null)
        val state = preparedReferenceSession(battle).copy(market = market)
        val port = StoryPort { _, _ -> error("a reviewed wage question cannot call the model") }
        val speech = CampaignSpeech(port, null, battle, DraftAudit.NONE, GmReferences(catalog) { true })
        val words = mapOf(RuleLanguage.RU to "Как работает Наём работников?", RuleLanguage.EN to "How do Hireling wages work?")
        for ((language, request) in words) {
            val line = HeroLine("p1", MoveKind.QUESTION, null, request)
            val command = CampaignCommand(
                "0".repeat(32),
                0,
                "p1",
                CampaignVerb.SPEAK,
                trialJson.valueToTree(mapOf("confirmed" to false, "line" to line)),
            )
            val after = speech.propose(CampaignId("gm-reference-test"), state, command)
            assertEquals(RuleQuestion.article("HIRE", language), after.base.answer?.reply)
            assertEquals(state, after.copy(base = after.base.copy(answer = state.base.answer)))
            val invented = SceneOffer("ANSWER", "It costs 57 GP.", "")
            val rejected = CampaignMarketAnswers(state, battle).answer(invented, line)
            assertFalse("57" in rejected.reply)
            assertEquals(null, ExactRule.translation(rejected))
        }
    }
}
