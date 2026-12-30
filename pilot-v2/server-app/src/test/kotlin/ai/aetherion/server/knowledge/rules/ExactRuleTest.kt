package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class ExactRuleTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    private val enabled = RoleKnowledgeConfig(gm = true, gmTools = true, rulesMcp = true, open5e = true)

    @Test
    fun everyTitleInBothLanguagesOpensTheCorrectReviewWithoutCallingTheModelOrToolPicker() {
        val port = StoryPort { role, _ -> error("Unexpected call to $role") }
        val director = KnowledgeDirector(port, catalog, file, enabled)
        val resource = requireNotNull(javaClass.getResourceAsStream("/knowledge/srd-5.2.1-names.tsv"))
        val rows = resource.bufferedReader().use { it.readLines() }
        assertEquals(DirectorRules.index(), rows.map { it.substringBefore('\t') })
        for (row in rows) {
            val (id, russian, english) = row.split('\t')
            for (title in russian.split('|') + english.split('|')) {
                verify(director, "Как работает $title?", id, RuleLanguage.RU)
                verify(director, "How does $title work?", id, RuleLanguage.EN)
            }
        }
    }

    private fun verify(director: KnowledgeDirector, words: String, id: String, language: RuleLanguage) {
        val query = trialJson.writeValueAsString(mapOf("current" to mapOf("kind" to "QUESTION", "words" to words)))
        val raw = director.propose(StoryRole.GM, query)
        val answer = trialJson.readValue(raw, Narration::class.java)
        val expected = DirectorRules.article(id, language)
        assertEquals(NarrationKind.ANSWER, answer.kind)
        assertTrue(answer.reply.startsWith(expected.getValue("rule")), words)
        assertTrue(expected.getValue("section") in answer.reply, words)
        val pair = requireNotNull(ExactRule.translation(answer))
        assertEquals(setOf("RU", "EN"), pair.keys)
        assertEquals(answer.reply, pair.getValue(language.name))
        assertTrue(pair.getValue("RU").none { it in 'A'..'Z' || it in 'a'..'z' }, id)
        assertTrue(pair.getValue("EN").none { it in 'А'..'я' || it == 'ё' || it == 'Ё' }, id)
    }

    @Test
    fun exactNamesIncludeArticleScopeAndIgnoreCaseAndSpacingButNeverConditionsOrPrivateText() {
        val ru = requireNotNull(ExactRule.answer(" Что означает  TOPPLE? ")).reply
        assertTrue("без активной концентрации" in ru)
        val en = requireNotNull(ExactRule.answer(" HOW   DO    Боевые   искусства work? ")).reply
        assertTrue("not yet available" in en)
        assertTrue("1к6" in requireNotNull(ExactRule.answer("Объясни правило Martial Arts die")).reply)
        assertTrue("Exhaustion" in requireNotNull(ExactRule.answer("Explain the rule Истощение")).reply)
        assertNull(ExactRule.translation(Narration(NarrationKind.ASK, ru, "")))
        assertNull(ExactRule.translation(Narration(NarrationKind.ANSWER, "$ru Дополнение.", "")))
        assertNull(ExactRule.translation(Narration(NarrationKind.ANSWER, "Имя жителя — Topple.", "")))
        for (query in listOf(
            "Как работает истощённый паром?", "Как работает не Истощение, а Кинжал?",
            "Как работает Опрокидывание против моего героя?", "Что означает Topple или Graze?",
            "How does Martial Arts affect me?", "How does Topple work? Roll now.",
            "Explain the rule other than Exhaustion", "Как работает Кинжал?", "Topple", "Как работает EXHAUSTION_LEVEL?",
        )) {
            assertNull(ExactRule.answer(query), query)
        }
    }

    @Test
    fun switchingTheRoleOrModeDoesNotTurnStatementsReviewsAndWorldQuestionsIntoAnswers() {
        val calls = mutableListOf<StoryRole>()
        val provider = StoryPort { role, _ ->
            calls += role
            "delegated"
        }
        val basic = """{"kind":"QUESTION","words":"Как работает Истощение?"}"""
        val question = """{"current":$basic}"""
        val off = KnowledgeDirector(provider, catalog, file, RoleKnowledgeConfig())
        val on = KnowledgeDirector(provider, catalog, file, RoleKnowledgeConfig(gm = true))
        assertEquals("delegated", off.propose(StoryRole.GM, question))
        assertEquals("delegated", on.propose(StoryRole.GM, question.replace("QUESTION", "FREE")))
        assertEquals("delegated", on.propose(StoryRole.CHECK, question))
        assertEquals("delegated", on.propose(StoryRole.GM, """{"current":$basic,"reviewAccounts":[]}"""))
        assertEquals(listOf(StoryRole.GM, StoryRole.GM, StoryRole.CHECK, StoryRole.GM), calls)
    }
}
