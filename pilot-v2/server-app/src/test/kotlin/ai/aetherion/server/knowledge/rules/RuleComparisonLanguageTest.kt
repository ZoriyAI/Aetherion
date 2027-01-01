package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.BlueprintId
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** Comparison language changes advisory presentation without entering the exact or single-article answer routes. */
internal class RuleComparisonLanguageTest : CombatFixture() {
    @Test
    fun englishComparisonKeepsPrimaryAdditionalAndRuleReferencesEnglish() {
        val ids = listOf("weapon:dagger", "spell:healing-word", "spell:cure-wounds")
        for (prefix in listOf("Compare", "What is the difference between", "  cOmPaRe")) {
            val words = "$prefix dagger and Healing Word and Cure Wounds and Exhaustion?"
            assertEquals(RuleLanguage.EN, RuleLanguage.from(words))
            val scene = trialJson.createObjectNode().apply { putObject("current").put("kind", "QUESTION").put("words", words) }
            val view = mapOf(
                "phase" to CampaignPhase.PLAY,
                "seat" to "p1",
                "sheet" to emptyMap<String, String>(),
                "equippedWeapon" to mapOf("id" to ids.first()),
                "selectedSpells" to listOf(ids[1]),
                "preparedCureWounds" to true,
            )
            GmReferences(catalog, { true }, PortfolioPlanner(null)).attach(scene, view, HeroLine("p1", MoveKind.QUESTION, null, words))
            assertEquals(ids.take(2), scene.at("/gmReferences/cards").map { it.path("id").asText() })
            val extra = scene.at("/gmReferences/otherNamed").single()
            val text = catalog.localizedText(BlueprintId(ids.last()), "EN")
            assertEquals(text.name, extra.required("name").asText())
            assertEquals(text.description, extra.required("description").asText())
            val rules = trialJson.valueToTree<ObjectNode>(DirectorRules.brief(StoryRole.GM, scene))
            assertFalse(Regex("[А-Яа-яЁё]").containsMatchIn(rules.required("cards").toString()))
            assertNull(ExactRule.answer(words))
            assertNull(RuleQuestion(catalog).resolve(scene) { error("comparison must retain ordinary GM routing") })
        }
    }

    @Test
    fun comparisonKeywordsInsideRussianOrOrdinarySpeechCannotSetTheLanguage() {
        val russian = listOf("Сравни dagger и Healing Word", "Чем отличается dagger от Cure Wounds?", "Как работает Compare?")
        for (words in russian + listOf("Compared daggers", "What is the difference between?")) {
            assertEquals(RuleLanguage.RU, RuleLanguage.from(words), words)
        }
        val textual = trialJson.createObjectNode().put("current", "What is the difference between dagger and Healing Word?")
        assertEquals(RuleLanguage.EN, RuleLanguage.from(textual))
    }
}
