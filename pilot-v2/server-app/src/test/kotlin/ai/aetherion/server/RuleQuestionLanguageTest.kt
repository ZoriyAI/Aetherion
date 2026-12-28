package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.BlueprintId
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class RuleQuestionLanguageTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    @Test
    fun everySupportedRuleHasAnEnglishArticleWithTheSameIdentityAndEvidence() {
        for (id in DirectorRules.index()) {
            val ru = DirectorRules.article(id)
            val en = DirectorRules.article(id, RuleLanguage.EN)
            assertEquals(ru.getValue("id"), en.getValue("id"))
            assertEquals(ru.getValue("section"), en.getValue("section"))
            assertTrue(en.getValue("rule").length in 20..360, id)
            assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(en.getValue("rule")), id)
        }
    }

    @Test
    fun knockoutEndsAfterItsRestAndCanEndEarlierInBothLanguages() {
        val ru = DirectorRules.article("KNOCKOUT").getValue("rule")
        val en = DirectorRules.article("KNOCKOUT", RuleLanguage.EN).getValue("rule")
        assertTrue("1 хит" in ru && "по завершении этого отдыха" in ru && "а раньше" in ru)
        assertTrue("1 HP" in en && "when that rest finishes" in en && "or earlier" in en)
        assertTrue("Медицина" in ru && "Medicine" in en)
    }

    @Test
    fun englishQuestionDeliversEnglishCardsAnswerAndClarificationWithoutNewProtocolFields() {
        val input = scene("How does Exhaustion work in combat?")
        for (selection in listOf("EXHAUSTION", "CLARIFY")) {
            val model = StoryPort { role, body ->
                assertEquals(StoryRole.GM, role)
                val query = trialJson.readTree(body)
                assertEquals(setOf("current", "rulesReference", "articleKeys"), query.fieldNames().asSequence().toSet())
                val rule = query.required("rulesReference").required("cards")[0].required("rule").asText()
                assertTrue("Exhaustion" in rule && "5 feet" in rule)
                trialJson.writeValueAsString(SceneOffer("ANSWER", selection, ""))
            }
            val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
            val answer = trialJson.readTree(director.propose(StoryRole.GM, input.toString()))
            val reply = answer.required("reply").asText()
            assertTrue("5 feet" in reply && "p. 181" in reply)
            assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(reply))
            if (selection == "CLARIFY") assertTrue("Please clarify" in reply)
            assertEquals("", answer.required("development").asText())
        }
    }

    @Test
    fun russianExplanationRemainsRussianEvenWithAnEnglishRuleName() {
        val input = scene("Как работает Topple?")
        input.set<ObjectNode>("rulesReference", trialJson.valueToTree(DirectorRules.brief(StoryRole.GM, input)))
        val reply = answer(input, "TOPPLE")
        assertTrue("Телосложения" in reply && "с. 90" in reply)
        assertFalse("Constitution" in reply)
        assertTrue("без активной концентрации" in reply)
        val english = scene("How does Topple work?")
        english.set<ObjectNode>("rulesReference", trialJson.valueToTree(DirectorRules.brief(StoryRole.GM, english)))
        assertTrue("Commoner without active Concentration" in answer(english, "TOPPLE"))
    }

    @Test
    fun catalogAnswerAndItsMasteryUseTheLanguageOfTheExplanationRequest() {
        val view = mapOf(
            "phase" to CampaignPhase.PLAY,
            "seat" to "p1",
            "sheet" to emptyMap<String, String>(),
            "equippedWeapon" to mapOf("id" to "weapon:dagger"),
        )
        for ((words, language) in listOf("How does a dagger work?" to RuleLanguage.EN, "Как работает кинжал?" to RuleLanguage.RU)) {
            val input = scene(words)
            val line = HeroLine("p1", MoveKind.QUESTION, null, words)
            GmReferences(catalog) { true }.attach(input, view, line)
            val reply = answer(input, "weapon:dagger")
            val text = catalog.localizedText(BlueprintId("weapon:dagger"), language.name)
            val description = if (language == RuleLanguage.RU) text.description.replace("1d4", "1к4") else text.description
            assertTrue(reply.startsWith(text.name + ". " + description))
            assertTrue(requireNotNull(DirectorRules.rule("NICK", language)) in reply)
            if (language == RuleLanguage.EN) {
                assertTrue("ordinary attack" in reply)
                assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(reply))
            } else {
                assertTrue("Обычная атака" in reply)
            }
            assertTrue(reply.length <= 600)
        }
    }

    @Test
    fun spellCatalogUsesEnglishWithoutGrantingAnActionOrResources() {
        val input = scene("Explain the rule Healing Word")
        input.set<ObjectNode>("gmReferences", trialJson.valueToTree(mapOf("cards" to listOf(mapOf("id" to "spell:healing-word")))))
        val reply = answer(input, "spell:healing-word")
        val text = catalog.localizedText(BlueprintId("spell:healing-word"), "EN")
        assertEquals(text.name + ". " + text.description, reply)
        assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(reply))
    }

    private fun scene(words: String): ObjectNode = trialJson.createObjectNode().also {
        it.set<ObjectNode>("current", trialJson.valueToTree(mapOf("kind" to "QUESTION", "words" to words)))
    }

    private fun answer(input: ObjectNode, key: String): String {
        val response = requireNotNull(
            RuleQuestion(catalog).resolve(input) { trialJson.writeValueAsString(SceneOffer("ANSWER", key, "")) },
        )
        val data = trialJson.readTree(response)
        assertEquals("ANSWER", data.required("kind").asText())
        assertEquals("", data.required("development").asText())
        return data.required("reply").asText()
    }
}
