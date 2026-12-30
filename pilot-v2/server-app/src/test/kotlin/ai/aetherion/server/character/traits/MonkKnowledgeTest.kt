package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class MonkKnowledgeTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    @Test
    fun exactTableQuestionsOfferBothLocalizedRulesWithoutWorldContext() {
        val questions = mapOf(
            "Как работают Боевые искусства?" to "MARTIAL_ARTS",
            "Как работает Шквал ударов?" to "FLURRY_BLOWS",
            "How does Martial Arts work?" to "MARTIAL_ARTS",
            "How does Flurry of Blows work?" to "FLURRY_BLOWS",
        )
        for ((words, key) in questions) {
            val original = question(words)
            val model = StoryPort { _, body ->
                val query = trialJson.readTree(body)
                assertFalse(query.has("world"))
                assertTrue(key in query.required("articleKeys").map { it.asText() })
                trialJson.writeValueAsString(SceneOffer("ANSWER", key, ""))
            }
            val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
            val answer = trialJson.readTree(director.propose(StoryRole.GM, original))
            val language = RuleLanguage.from(trialJson.readTree(original))
            assertTrue(DirectorRules.article(key, language).getValue("rule") in answer.required("reply").asText())
            assertTrue("50" in answer.required("reply").asText())
            assertEquals("ANSWER", answer.required("kind").asText())
            assertEquals("", answer.required("development").asText())
        }
    }

    @Test
    fun narrativeAndContextualMonkQuestionsRetainTheWorldAndNormalRouting() {
        val model = StoryPort { _, body ->
            val context = trialJson.readTree(body)
            assertFalse(context.has("articleKeys"))
            assertTrue(context.has("world"))
            "world-answer"
        }
        val director = KnowledgeDirector(model, catalog, file, RoleKnowledgeConfig(gm = true))
        for (words in listOf(
            "Как работают Боевые искусства у этого жителя?",
            "Как работает Шквал ударов в истории этого монастыря?",
            "How does Flurry of Blows look in this world?",
            "How do Martial Arts work for the captain?",
            "Кто научил стражника Шквалу ударов?",
        )) {
            assertEquals("world-answer", director.propose(StoryRole.GM, question(words)))
        }
    }

    @Test
    fun primaryRuleFactsKeepIndependentChoicesAndDistinctEquipmentConditions() {
        val die = DirectorRules.article("MARTIAL_DIE", RuleLanguage.EN).getValue("rule")
        assertTrue("Independently" in die && "Dexterity instead of Strength" in die && "1d6" in die)
        assertTrue("same ability for both" in die && "1d12" in die)
        val martial = DirectorRules.article("MARTIAL_ARTS", RuleLanguage.EN).getValue("rule")
        assertTrue("No earlier attack" in martial && "no armor or Shield" in martial)
        val flurry = DirectorRules.article("FLURRY_BLOWS", RuleLanguage.EN).getValue("rule")
        assertTrue("one Bonus Action and 1 Focus Point" in flurry && "two Unarmed Strikes" in flurry)
        assertTrue("no armor restriction of its own" in flurry && "no second Bonus Action" in flurry)
        val weapons = DirectorRules.article("MONK_WEAPONS", RuleLanguage.EN).getValue("rule")
        assertTrue("Simple Melee" in weapons && "Light property" in weapons && "never weapon attacks" in weapons)
    }

    @Test
    fun legalMonkChoicesRetrieveCurrentAdviceWithoutMiningPreviousEvents() {
        for ((order, expected) in listOf(
            "ART_STR_DIE" to "MARTIAL_ARTS",
            "BONUS_DEX_DIE:target" to "MARTIAL_ARTS",
            "ACCEPT_ART_DEX_FIXED" to "MARTIAL_ARTS",
            "FLURRY_STR_FIXED:target" to "FLURRY_BLOWS",
            "FOLLOW_DEX_DIE:target" to "FLURRY_BLOWS",
        )) {
            val scene = trialJson.readTree("""{"battle":{"legal":["$order"]},"history":"Patient Defense"}""")
            val brief = DirectorRules.brief(StoryRole.GM, scene)
            assertEquals(expected, (brief.getValue("cards") as List<*>).first().let { it as Map<*, *> }["id"])
            assertEquals(0, brief["matched"])
        }
    }

    @Test
    fun localRuleToolExportsNewCardsWithTheirStableIdentityAndEvidence() {
        val ids = listOf("MARTIAL_ARTS", "MONK_WEAPONS", "MARTIAL_DIE", "FLURRY_BLOWS")
        val result = CatalogMcpTools.ruleCards(trialJson.valueToTree(mapOf("topics" to ids)))
        assertEquals("ADVISORY", result["usage"])
        assertEquals(ids.map { DirectorRules.article(it) }, result["cards"])
        for (id in ids) assertEquals("50", DirectorRules.article(id)["section"]?.substringBefore('–'))
    }

    private fun question(words: String): String = trialJson.writeValueAsString(
        mapOf("current" to mapOf("kind" to "QUESTION", "words" to words), "world" to "VISIBLE_WORLD"),
    )
}
