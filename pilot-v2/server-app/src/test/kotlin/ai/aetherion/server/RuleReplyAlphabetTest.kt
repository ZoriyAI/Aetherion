package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.CatalogText
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RuleReplyAlphabetTest : CombatFixture() {
    private val wrong = mapOf(RuleLanguage.RU to Regex("\\p{IsLatin}"), RuleLanguage.EN to Regex("\\p{IsCyrillic}"))

    @Test
    fun completeRuleAnswersAndClarificationsUseOneAlphabetIncludingTheSourceAndScope() {
        for (language in RuleLanguage.entries) {
            for (id in DirectorRules.index()) {
                verifyArticle(language, id)
            }
        }
    }

    private fun verifyArticle(language: RuleLanguage, id: String) {
        val card = DirectorRules.article(id, language)
        val context = question(language, articleTopic(language, id))
        val rules = mapOf("matched" to 1, "cards" to listOf(card))
        context.set<ObjectNode>("rulesReference", trialJson.valueToTree(rules))
        for (selection in listOf(id, "CLARIFY")) {
            val reply = answer(context, selection)
            assertTrue(reply.contains(card.getValue("rule")) && reply.contains(card.getValue("section")), id)
            assertTrue("5.2.1" in reply, id)
            assertFalse(wrong.getValue(language).containsMatchIn(reply), "$language $selection $id")
        }
    }

    private fun articleTopic(language: RuleLanguage, id: String): String {
        val names = mapOf(
            "MARTIAL_ARTS" to ("Боевые искусства" to "Martial Arts"),
            "MONK_WEAPONS" to ("Оружие монаха" to "Monk weapons"),
            "MARTIAL_DIE" to ("Кость боевых искусств" to "Martial Arts die"),
            "FLURRY_BLOWS" to ("Шквал ударов" to "Flurry of Blows"),
        )
        val name = names[id] ?: return "Topple"
        return if (language == RuleLanguage.RU) name.first else name.second
    }

    @Test
    fun masteryTermsInTheBookAndInTheClientLeadToTheSameRule() {
        val aliases = mapOf(
            "TOPPLE" to listOf("Опрокидывание", "Опрокидывающее"),
            "CLEAVE" to listOf("Рассечение", "Рассекающее"),
            "GRAZE" to listOf("Касательный удар", "Задевающее"),
            "NICK" to listOf("Подрез", "Выпад", "Быстрое"),
            "PUSH" to listOf("Отталкивание", "Отталкивающее"),
            "SAP" to listOf("Ослабление", "Ослабляющее"),
            "SLOW" to listOf("Замедление", "Замедляющее"),
            "VEX" to listOf("Досаждение", "Отвлекающее"),
        )
        for ((id, names) in aliases) {
            for (name in names + id.lowercase()) {
                val context = question(RuleLanguage.RU, name)
                val cards = DirectorRules.brief(StoryRole.GM, context)
                assertTrue((cards["matched"] as Int) >= 1, name)
                assertEquals(DirectorRules.article(id), (cards["cards"] as List<*>).first(), name)
            }
        }
        val ordinary = question(RuleLanguage.RU, "быстрое течение в порту")
        assertEquals(0, DirectorRules.brief(StoryRole.GM, ordinary)["matched"])
    }

    @Test
    fun weaponAndSpellHelpUsesLocalizedDiceWithoutChangingTheCatalog() {
        val weapons = catalog.listAccepted(CatalogDomain.WEAPON).map { it.id.raw }
        assertEquals(38, weapons.size)
        val spells = CampaignSpell.entries.map { it.id } + "spell:cure-wounds"
        for (key in weapons + spells) {
            val domain = if (key in weapons) CatalogDomain.WEAPON else CatalogDomain.SPELL
            val id = BlueprintId(key)
            val card = requireNotNull(LocalSqliteReferenceProvider(catalog).card(id, domain))
            for (language in RuleLanguage.entries) {
                verifyReference(language, id, card)
            }
        }
        assertTrue("1d4" in catalog.localizedText(BlueprintId("weapon:dagger"), "RU").description)
    }

    private fun verifyReference(language: RuleLanguage, id: BlueprintId, card: ReferenceCard) {
        val key = id.raw
        val text = if (language == RuleLanguage.RU) card.ru else card.en
        val original = catalog.localizedText(id, language.name)
        assertEquals(original.name, text.name)
        assertEquals(original.description, text.description.replace(Regex("к(?=[0-9])"), "d"), key)
        val context = question(language)
        context.set<ObjectNode>("gmReferences", trialJson.valueToTree(mapOf("cards" to listOf(card))))
        val reply = answer(context, key)
        assertTrue(reply.startsWith(text.name + ". " + text.description), key)
        assertFalse(wrong.getValue(language).containsMatchIn(reply), "$language $key")
    }

    @Test
    fun catalogPresentationCoversBothLanguagesEvenForDescriptionsTooLongForAnAnswer() {
        val entries = catalog.listAccepted(CatalogDomain.SPELL) + catalog.listAccepted(CatalogDomain.WEAPON)
        assertEquals(377, entries.size)
        for (record in entries) {
            for (language in RuleLanguage.entries) {
                val original = catalog.localizedText(record.id, language.name)
                val display = language.reference(original)
                assertEquals(original.name, display.name)
                assertFalse(wrong.getValue(language).containsMatchIn(display.name + display.description), record.id.raw)
                assertEquals(original.description, display.description.replace(Regex("к(?=[0-9])"), "d"), record.id.raw)
            }
        }
    }

    @Test
    fun diceFormattingCannotRewriteNamesIdentifiersOrEmbeddedCharacters() {
        val text = CatalogText("D20", "1d4 + 2d8, d20. Alud20 d8th _d6 дd6")
        assertEquals(text.copy(description = "1к4 + 2к8, к20. Alud20 d8th _d6 дd6"), RuleLanguage.RU.reference(text))
        assertEquals(text, RuleLanguage.EN.reference(text))
    }

    private fun question(language: RuleLanguage, topic: String = "Topple"): ObjectNode {
        val words = if (language == RuleLanguage.RU) "Как работает $topic?" else "How does $topic work?"
        return trialJson.createObjectNode().apply { putObject("current").put("kind", "QUESTION").put("words", words) }
    }

    private fun answer(context: ObjectNode, selection: String): String {
        val result = RuleQuestion(catalog).resolve(context) { trialJson.writeValueAsString(SceneOffer("ANSWER", selection, "")) }
        return trialJson.readTree(requireNotNull(result) { selection }).required("reply").asText()
    }
}
