package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Real observer admission feeds the single-key consumer; no fixture prose can become a rule or command. */
internal class RuleAdditionalArticlesTest : CombatFixture() {
    private val ids = listOf("weapon:dagger", "spell:healing-word", "spell:cure-wounds")

    @Test
    fun additionalArticleIsSelectableInBothLanguagesWithoutAppendingUnselectedEvidence() {
        for (language in RuleLanguage.entries) {
            val scene = attached(language)
            assertEquals(listOf(ids.last()), scene.at("/gmReferences/otherNamed").map { it.path("id").asText() })
            val before = scene.deepCopy()
            val result = resolve(scene, SceneOffer("ANSWER", ids.last(), ""))
            val text = language.reference(catalog.localizedText(BlueprintId(ids.last()), language.name))
            assertEquals(text.name + ". " + text.description, result.required("reply").asText())
            assertEquals("ANSWER", result.required("kind").asText())
            assertEquals("", result.required("development").asText())
            assertEquals(before, scene)
        }
    }

    @Test
    fun clarificationWithSeveralArticlesNeverSelectsAReferenceOnTheModelsBehalf() {
        for (language in RuleLanguage.entries) {
            val scene = attached(language)
            val reply = resolve(scene, SceneOffer("ANSWER", "CLARIFY", "")).required("reply").asText()
            assertEquals(prompt(language), reply)
            val mixed = trialJson.createObjectNode().apply {
                putObject("current").put("kind", "QUESTION").put("words", scene.at("/current/words").asText())
                putObject("gmReferences").putArray("otherNamed").addObject().put("id", ids.last())
                val rules = mapOf("matched" to 1, "cards" to listOf(mapOf("id" to "EXHAUSTION")))
                set<ObjectNode>("rulesReference", trialJson.valueToTree(rules))
            }
            val answer = requireNotNull(RuleQuestion(catalog).resolve(mixed) { offer("CLARIFY") })
            assertEquals(prompt(language), trialJson.readTree(answer).required("reply").asText())
        }
    }

    @Test
    fun additionalReferencesCannotAuthorizeUnknownUnselectedOrNonAnswerModelOutput() {
        val scene = attached(RuleLanguage.EN)
        val before = scene.deepCopy()
        val rejected = listOf(
            SceneOffer("ANSWER", "spell:fire-bolt", ""),
            SceneOffer("ANSWER", "spell:missing", ""),
            SceneOffer("ANSWER", ids.first() + "+" + ids.last(), ""),
            SceneOffer("ANSWER", "Cast Cure Wounds now", ""),
            SceneOffer("ANSWER", ids.last(), "Spend a spell slot"),
            SceneOffer("NEWS_OPENING", ids.last(), ""),
        )
        for (selection in rejected) {
            assertThrows(StorageFailure.Unavailable::class.java) { resolve(scene, selection) }
            assertEquals(before, scene)
        }
    }

    @Test
    fun additionalTextAndUnsupportedCatalogDomainsCannotSupplyAnArticle() {
        val scene = attached(RuleLanguage.EN)
        val references = scene.required("gmReferences") as ObjectNode
        val extras = references.putArray("otherNamed")
        extras.addObject().put("id", ids.last()).put("name", "PRIVATE_FORGED_NAME").put("description", "PRIVATE_FORGED_RULE")
        extras.addObject().put("id", "spell:missing")
        extras.addObject().put("id", catalog.listAccepted(CatalogDomain.ARMOR).first().id.raw)
        extras.addObject().put("id", ids.last())
        references.put("additionalTopicsPending", true)
        val reply = resolve(scene, SceneOffer("ANSWER", ids.last(), "")).required("reply").asText()
        assertFalse("PRIVATE_" in reply)
        assertTrue(catalog.localizedText(BlueprintId(ids.last()), "EN").description in reply)
    }

    private fun attached(language: RuleLanguage): ObjectNode {
        val names = ids.map { catalog.localizedText(BlueprintId(it), language.name).name }
        val words = if (language == RuleLanguage.EN) {
            "How do ${names.joinToString(" and ")} work?"
        } else {
            "Как работают ${names.joinToString(" и ")}?"
        }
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
        return scene
    }

    private fun resolve(scene: ObjectNode, selection: SceneOffer) = trialJson.readTree(
        requireNotNull(
            RuleQuestion(catalog).resolve(scene) { body ->
                val query = trialJson.readTree(body)
                assertEquals(ids + "CLARIFY", query.required("articleKeys").map { it.asText() })
                trialJson.writeValueAsString(selection)
            },
        ),
    )

    private fun offer(key: String) = trialJson.writeValueAsString(SceneOffer("ANSWER", key, ""))

    private fun prompt(language: RuleLanguage) = if (language == RuleLanguage.EN) {
        "Please clarify which rule or property you want explained."
    } else {
        "Уточните, какое правило или свойство вы хотите разобрать."
    }
}
